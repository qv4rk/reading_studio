package com.feisttech.readingroom

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.zip.ZipInputStream

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var google: GoogleTts
    private lateinit var audio: AudioHub
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var wl: PowerManager.WakeLock? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val fsEx = Executors.newFixedThreadPool(2)
    private val jobs = ConcurrentHashMap<String, FileOps.Job>()
    private val reqFile = 41
    private val reqPick = 42
    private var pickDest = ""
    private var pageReady = false
    private var pendingIncoming: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Engine.init(this)
        try {
            LocalTts.tokensText = assets.open("kokoro-tokens.txt").bufferedReader().use { it.readText() }
        } catch (t: Throwable) {
        }

        val root = FrameLayout(this)
        root.setFitsSystemWindows(true)
        web = WebView(this)
        web.setBackgroundColor(0xFF10131A.toInt())
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)

        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.allowFileAccess = true
        s.setSupportZoom(false)
        s.mediaPlaybackRequiresUserGesture = false
        WebView.setWebContentsDebuggingEnabled(true)

        web.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                pageReady = true
                val p = pendingIncoming
                if (p != null) {
                    pendingIncoming = null
                    emit(p)
                }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?, filePathCallback: ValueCallback<Array<Uri>>?, fileChooserParams: FileChooserParams?
            ): Boolean {
                fileCb?.onReceiveValue(null)
                fileCb = filePathCallback
                val i = Intent(Intent.ACTION_GET_CONTENT)
                i.addCategory(Intent.CATEGORY_OPENABLE)
                i.type = "*/*"
                startActivityForResult(Intent.createChooser(i, "Choose a file"), reqFile)
                return true
            }
        }

        google = GoogleTts(applicationContext) { json -> emit(json) }
        audio = AudioHub(applicationContext, { json -> emit(json) }, google)
        web.addJavascriptInterface(Bridge(), "Native")
        web.loadUrl("file:///android_asset/index.html")
        handleIntent(intent)
        scope.launch {
            try {
                makeFolders()
            } catch (t: Throwable) {
            }
        }

        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 1)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == reqFile) {
            var r: Array<Uri>? = null
            if (resultCode == RESULT_OK && data != null) r = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
            fileCb?.onReceiveValue(r)
            fileCb = null
        } else if (requestCode == reqPick) {
            val u = if (resultCode == RESULT_OK) data?.data else null
            if (u != null) copyPicked(u, pickDest) else emit(modelEvent("error", "No file was chosen.", ""))
        } else {
            super.onActivityResult(requestCode, resultCode, data)
        }
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    /** The phone is short of memory: give back what can be loaded again later. */
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            val had = Engine.loadedName.isNotEmpty() || LocalTts.loadedMb() > 0
            Engine.release()
            LocalTts.unloadAll()
            if (had) emit(JSONObject().put("type", "mem").put("msg", "The phone ran low on memory, so Reading Room released its loaded models.").toString())
        }
    }

    private fun handleIntent(i: Intent?) {
        if (i == null) return
        var text: String? = null
        var mode = "open"
        when (i.action) {
            Intent.ACTION_PROCESS_TEXT -> {
                text = i.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
                mode = "read"
            }
            Intent.ACTION_SEND -> text = i.getStringExtra(Intent.EXTRA_TEXT)
            "com.feisttech.scriptorium.READ" -> {
                text = i.getStringExtra("text")
                mode = i.getStringExtra("mode") ?: "open"
            }
        }
        if (text.isNullOrBlank()) return
        val json = JSONObject().put("type", "incoming").put("text", text).put("mode", mode).toString()
        if (pageReady) emit(json) else pendingIncoming = json
    }

    private fun sharedRoot(): File = File(Environment.getExternalStorageDirectory(), "Scriptorium")
    private fun libDir(): File { val d = File(sharedRoot(), "readingroom/library"); d.mkdirs(); return d }
    private fun safeName(n: String): String = n.replace(Regex("[^A-Za-z0-9._-]"), "_")

    private fun makeFolders(): String {
        val r = sharedRoot()
        val subs = arrayOf(
            "readingroom", "readingroom/voices", "stacks", "scribe", "ai-models/llm", "ai-models/whisper",
            "ai-models/piper", "ai-models/kokoro"
        )
        for (s in subs) File(r, s).mkdirs()
        return if (File(r, "ai-models/llm").isDirectory) r.absolutePath
        else "error: could not create " + r.absolutePath + ". Allow All files access first."
    }

    private fun modelEvent(state: String, msg: String, path: String): String =
        JSONObject().put("type", "model").put("state", state).put("msg", msg).put("path", path).toString()

    private fun fsEvent(id: String, state: String, msg: String, extra: JSONObject? = null): String {
        val o = JSONObject().put("type", "fs").put("id", id).put("state", state).put("msg", msg)
        if (extra != null) for (k in extra.keys()) o.put(k, extra.get(k))
        return o.toString()
    }

    private fun unzipTo(zf: File, dest: File) {
        dest.mkdirs()
        val base = dest.canonicalPath
        ZipInputStream(zf.inputStream().buffered()).use { zis ->
            var e = zis.nextEntry
            while (e != null) {
                val out = File(dest, e.name)
                if (!out.canonicalPath.startsWith(base)) throw IllegalStateException("Unsafe entry in the zip file.")
                if (e.isDirectory) out.mkdirs() else {
                    out.parentFile?.mkdirs()
                    FileOutputStream(out).use { fo -> zis.copyTo(fo) }
                }
                zis.closeEntry()
                e = zis.nextEntry
            }
        }
    }

    private fun finishModelFile(f: File): String {
        if (f.name.lowercase().endsWith(".zip") && f.parentFile?.name == "llm") {
            val d = File(f.parentFile, f.name.substring(0, f.name.length - 4))
            emit(modelEvent("progress", "Unpacking " + f.name + "…", ""))
            unzipTo(f, d)
            return d.absolutePath
        }
        return f.absolutePath
    }

    private fun copyStream(ins: java.io.InputStream, out: File, label: String, size: Long) {
        var done = 0L
        var tick = 0L
        out.parentFile?.mkdirs()
        FileOutputStream(out).use { fo ->
            val buf = ByteArray(1 shl 20)
            while (true) {
                val n = ins.read(buf)
                if (n < 0) break
                fo.write(buf, 0, n)
                done += n
                val now = System.currentTimeMillis()
                if (now - tick > 1000) {
                    tick = now
                    val tot = if (size > 0) " of " + (size / 1048576L) + " MB" else ""
                    emit(modelEvent("progress", label + " " + (done / 1048576L) + " MB" + tot, ""))
                }
            }
        }
    }

    private fun destFolder(dest: String): File {
        val d = if (dest.isBlank()) File(sharedRoot(), "ai-models/llm") else File(dest)
        d.mkdirs()
        return d
    }

    private fun copyPicked(uri: Uri, dest: String) {
        scope.launch {
            try {
                makeFolders()
                var name = "file.bin"
                var size = -1L
                contentResolver.query(uri, null, null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        val si = c.getColumnIndex(OpenableColumns.SIZE)
                        if (ni >= 0) name = c.getString(ni) ?: name
                        if (si >= 0 && !c.isNull(si)) size = c.getLong(si)
                    }
                }
                name = name.replace(Regex("[^A-Za-z0-9._-]"), "_")
                val out = File(destFolder(dest), name)
                val ins = contentResolver.openInputStream(uri) ?: throw IllegalStateException("Could not open the chosen file.")
                ins.use { copyStream(it, out, "Copying " + name + "…", size) }
                val p = finishModelFile(out)
                emit(modelEvent("done", "Saved in " + out.parentFile?.absolutePath, p))
            } catch (t: Throwable) {
                emit(modelEvent("error", t.message ?: t.toString(), ""))
            }
        }
    }

    private fun downloadUrl(url: String, nameIn: String, dest: String) {
        scope.launch {
            try {
                makeFolders()
                val conn = URL(url).openConnection() as HttpURLConnection
                conn.instanceFollowRedirects = true
                conn.connectTimeout = 20000
                conn.readTimeout = 30000
                conn.setRequestProperty("User-Agent", "ReadingRoom/3.0")
                val code = conn.responseCode
                if (code !in 200..299) throw IllegalStateException("The server answered " + code + ".")
                var name = nameIn.trim()
                if (name.isEmpty()) name = Uri.parse(url).lastPathSegment ?: "download.bin"
                name = name.replace(Regex("[^A-Za-z0-9._-]"), "_")
                val size = conn.contentLengthLong
                val out = File(destFolder(dest), name)
                conn.inputStream.use { copyStream(it, out, "Downloading " + name + "…", size) }
                conn.disconnect()
                val p = finishModelFile(out)
                emit(modelEvent("done", "Saved in " + out.parentFile?.absolutePath, p))
            } catch (t: Throwable) {
                emit(modelEvent("error", t.message ?: t.toString(), ""))
            }
        }
    }

    fun emit(json: String) {
        web.post { web.evaluateJavascript("window.__native&&window.__native.emit(" + JSONObject.quote(json) + ")", null) }
    }

    private fun llmEvent(state: String, msg: String, kind: String = ""): String =
        JSONObject().put("type", "llm").put("state", state).put("msg", msg).put("kind", kind).toString()

    private fun setAlive(on: Boolean) {
        try {
            if (on) {
                startForegroundService(Intent(this, KeepAliveService::class.java))
                if (wl == null) {
                    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                    val w = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "readingroom:alive")
                    w.acquire(4L * 60L * 60L * 1000L)
                    wl = w
                }
            } else {
                stopService(Intent(this, KeepAliveService::class.java))
                wl?.release()
                wl = null
            }
        } catch (t: Throwable) {
        }
    }

    override fun onDestroy() {
        try { audio.release() } catch (e: Throwable) { }
        try { google.shutdown() } catch (e: Throwable) { }
        Engine.release()
        LocalTts.unloadAll()
        setAlive(false)
        super.onDestroy()
    }

    private fun paths(json: String): List<File> {
        val a = JSONArray(json)
        return (0 until a.length()).map { File(a.getString(it)) }
    }

    /** Runs a copy, move, delete or trash job in the background and reports progress as "fs" events. */
    private fun runJob(id: String, label: String, work: (FileOps.Job, (Long) -> Unit, (String) -> Unit) -> JSONObject?) {
        val job = FileOps.Job(id)
        jobs[id] = job
        fsEx.execute {
            var done = 0L
            var tick = 0L
            try {
                emit(fsEvent(id, "progress", label + "…"))
                val res = work(job, { n ->
                    done += n
                    val now = System.currentTimeMillis()
                    if (now - tick > 600) { tick = now; emit(fsEvent(id, "progress", label + "… " + (done / 1048576L) + " MB")) }
                }, { m -> emit(fsEvent(id, "progress", m)) })
                emit(fsEvent(id, "done", label + " finished.", res))
            } catch (c: FileOps.Cancelled) {
                emit(fsEvent(id, "error", "Stopped."))
            } catch (t: Throwable) {
                emit(fsEvent(id, "error", t.message ?: t.toString()))
            } finally {
                jobs.remove(id)
            }
        }
    }

    inner class Bridge {
        // ---- state and basics ----
        @JavascriptInterface fun getState(): String = try {
            val f = File(filesDir, "state.json"); if (f.exists()) f.readText() else ""
        } catch (t: Throwable) { "" }

        @JavascriptInterface fun setState(s: String) {
            try { File(filesDir, "state.json").writeText(s) } catch (t: Throwable) { }
        }

        @JavascriptInterface fun copy(t: String) {
            runOnUiThread {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("reading-room", t))
            }
        }

        @JavascriptInterface fun saveFile(name: String, text: String): String {
            return try {
                val cv = ContentValues()
                cv.put(MediaStore.Downloads.DISPLAY_NAME, name)
                cv.put(MediaStore.Downloads.MIME_TYPE, if (name.endsWith(".json")) "application/json" else "text/plain")
                cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv)
                if (uri == null) "error: could not create the file" else {
                    contentResolver.openOutputStream(uri)?.use { it.write(text.toByteArray(Charsets.UTF_8)) }
                    "ok:Download/" + name
                }
            } catch (t: Throwable) { "error: " + (t.message ?: t.toString()) }
        }

        @JavascriptInterface fun appInfo(): String {
            val o = JSONObject()
            o.put("version", "3.2.0").put("package", packageName).put("sdk", Build.VERSION.SDK_INT).put("android", Build.VERSION.RELEASE)
            o.put("device", Build.MANUFACTURER + " " + Build.MODEL)
            o.put("soc", if (Build.VERSION.SDK_INT >= 31) Build.SOC_MANUFACTURER + " " + Build.SOC_MODEL else "n/a")
            o.put("filesDir", filesDir.absolutePath).put("dataDir", filesDir.parentFile?.absolutePath ?: "")
            o.put("cacheDir", cacheDir.absolutePath).put("extDir", getExternalFilesDir(null)?.absolutePath ?: "")
            o.put("shared", sharedRoot().absolutePath)
            o.put("localEngineBuilt", LocalTts.BUILT_IN)
            return o.toString()
        }

        @JavascriptInterface fun openUrl(u: String) {
            runOnUiThread { try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u))) } catch (t: Throwable) { } }
        }

        @JavascriptInterface fun keepAlive(on: Boolean) { runOnUiThread { setAlive(on) } }

        @JavascriptInterface fun hasAllFiles(): Boolean =
            if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
            else checkSelfPermission("android.permission.WRITE_EXTERNAL_STORAGE") == PackageManager.PERMISSION_GRANTED

        @JavascriptInterface fun askAllFiles() {
            runOnUiThread {
                try {
                    if (Build.VERSION.SDK_INT >= 30) {
                        startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + packageName)))
                    } else {
                        requestPermissions(arrayOf("android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.READ_EXTERNAL_STORAGE"), 2)
                    }
                } catch (t: Throwable) {
                    try { startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)) } catch (e: Throwable) { }
                }
            }
        }

        @JavascriptInterface fun ensureFolders(): String = try { makeFolders() } catch (t: Throwable) { "error: " + (t.message ?: t.toString()) }
        @JavascriptInterface fun scriptoriumPath(): String = sharedRoot().absolutePath

        @JavascriptInterface fun writeShared(rel: String, text: String): String {
            return try {
                val parts = rel.split("/").filter { it.isNotBlank() && it != ".." && it != "." }
                    .map { it.replace(Regex("[^A-Za-z0-9._ -]"), "_") }
                if (parts.isEmpty()) "error: empty path" else {
                    val f = File(sharedRoot(), parts.joinToString("/"))
                    f.parentFile?.mkdirs()
                    f.writeText(text)
                    "ok:" + f.absolutePath
                }
            } catch (t: Throwable) { "error: " + (t.message ?: t.toString()) }
        }

        @JavascriptInterface fun readTextFile(path: String): String = try {
            val f = File(path)
            if (!f.isFile) "ERR:not a file" else if (f.length() > 26214400L) "ERR:file is larger than 25 MB" else f.readText()
        } catch (t: Throwable) { "ERR:" + (t.message ?: t.toString()) }

        // ---- library ----
        @JavascriptInterface fun libWrite(name: String, text: String): String = try {
            File(libDir(), safeName(name)).writeText(text); "ok"
        } catch (t: Throwable) { "error: " + (t.message ?: t.toString()) }

        @JavascriptInterface fun libRead(name: String): String = try {
            val f = File(libDir(), safeName(name)); if (f.exists()) f.readText() else ""
        } catch (t: Throwable) { "" }

        @JavascriptInterface fun libDelete(id: String): Boolean = try {
            val a = File(libDir(), safeName(id + ".json")).delete()
            val b = File(libDir(), safeName(id + ".meta.json")).delete()
            a || b
        } catch (t: Throwable) { false }

        @JavascriptInterface fun libMetas(): String {
            val arr = JSONArray()
            try {
                libDir().listFiles()?.filter { it.name.endsWith(".meta.json") }?.forEach { f ->
                    try { arr.put(JSONObject(f.readText())) } catch (t: Throwable) { }
                }
            } catch (t: Throwable) { }
            return arr.toString()
        }

        // ---- speech ----
        @JavascriptInterface fun speechStatus(): String {
            val o = JSONObject()
            o.put("google", JSONObject().put("ready", google.ready).put("engine", google.engineUsed).put("error", google.lastErr).put("engines", google.enginesJson()))
            o.put("local", LocalTts.status())
            o.put("edge", JSONObject().put("last", EdgeTts.lastStatus).put("chromium", EdgeTts.chromium).put("calls", audio.edgeCalls))
            o.put("lastError", audio.lastError)
            o.put("cacheMb", audio.cacheBytes() / 1048576L)
            return o.toString()
        }

        @JavascriptInterface fun googleVoices(): String = google.voicesJson()
        @JavascriptInterface fun piperVoices(): String = LocalTts.scanPiper().toString()

        @JavascriptInterface fun speak(id: String, engine: String, voice: String, text: String, rate: Double, pitch: Double) {
            audio.speak(id, engine, voice, text, rate.toFloat(), pitch.toFloat())
        }

        @JavascriptInterface fun prefetch(engine: String, voice: String, text: String, rate: Double, pitch: Double) {
            audio.prefetch(engine, voice, text, rate.toFloat(), pitch.toFloat())
        }

        @JavascriptInterface fun stopSpeak() { audio.stop() }

        @JavascriptInterface fun synthFile(id: String, engine: String, voice: String, text: String, rate: Double, pitch: Double, folder: String, fname: String) {
            val d = File(sharedRoot(), "readingroom/" + folder.replace(Regex("[^A-Za-z0-9 _-]"), "_"))
            val ext = if (engine == "edge") ".mp3" else ".wav"
            val base = fname.replace(Regex("[^A-Za-z0-9._-]"), "_").replace(Regex("\\.(wav|mp3)$"), "")
            audio.synthFile(id, engine, voice, text, rate.toFloat(), pitch.toFloat(), File(d, base + ext).absolutePath)
        }

        /** Prepares a Piper or Kokoro voice ahead of time so the first line does not wait. */
        @JavascriptInterface fun prepareVoice(id: String, engine: String, voice: String) {
            scope.launch {
                try {
                    emit(JSONObject().put("type", "prep").put("id", id).put("state", "progress").put("msg", "Preparing the voice…").toString())
                    val f = File(cacheDir, "prep-$id.wav")
                    val err = LocalTts.synth(engine, voice, "Ready.", 1f, f)
                    f.delete()
                    if (err != null) emit(JSONObject().put("type", "prep").put("id", id).put("state", "error").put("msg", err).toString())
                    else emit(JSONObject().put("type", "prep").put("id", id).put("state", "done").put("msg", "The voice is ready.").toString())
                } catch (t: Throwable) {
                    emit(JSONObject().put("type", "prep").put("id", id).put("state", "error").put("msg", t.message ?: t.toString()).toString())
                }
            }
        }

        @JavascriptInterface fun getSpeechData(id: String) {
            scope.launch {
                try {
                    makeFolders()
                    LocalTts.downloadEspeak { m -> emit(JSONObject().put("type", "prep").put("id", id).put("state", "progress").put("msg", m).toString()) }
                    emit(JSONObject().put("type", "prep").put("id", id).put("state", "done").put("msg", "Speech data is in place.").toString())
                } catch (t: Throwable) {
                    emit(JSONObject().put("type", "prep").put("id", id).put("state", "error").put("msg", t.message ?: t.toString()).toString())
                }
            }
        }

        @JavascriptInterface fun edgeVoiceList(id: String) {
            scope.launch {
                try {
                    val txt = EdgeTts.fetchVoiceList()
                    val f = File(sharedRoot(), "readingroom/voices/edge-voices.json")
                    f.parentFile?.mkdirs()
                    f.writeText(txt)
                    emit(JSONObject().put("type", "prep").put("id", id).put("state", "done").put("msg", "Saved the Edge voice list.").put("json", txt).toString())
                } catch (t: Throwable) {
                    emit(JSONObject().put("type", "prep").put("id", id).put("state", "error").put("msg", t.message ?: t.toString()).toString())
                }
            }
        }

        @JavascriptInterface fun clearAudioCache(): Long = audio.clearCache()

        // ---- language model ----
        @JavascriptInterface fun llmStart(model: String, force: Boolean) {
            scope.launch {
                try {
                    Engine.ensureLoaded(this@MainActivity, model, force) { msg -> emit(llmEvent("progress", msg)) }
                    emit(llmEvent("ready", ""))
                } catch (t: Throwable) {
                    Engine.lastError = t.toString()
                    emit(llmEvent("error", t.message ?: t.toString(), if (t is ModelTooBig) "memory" else ""))
                }
            }
        }

        @JavascriptInterface fun chat(id: String, payload: String) {
            scope.launch {
                try {
                    val o = JSONObject(payload)
                    val arr = o.getJSONArray("messages")
                    var sys = ""
                    var usr = ""
                    for (i in 0 until arr.length()) {
                        val m = arr.getJSONObject(i)
                        if (m.getString("role") == "system") sys = m.getString("content") else usr = m.getString("content")
                    }
                    val text = Engine.chat(sys, usr, o.optInt("max_tokens", 200))
                    emit(JSONObject().put("type", "chat").put("id", id).put("ok", true).put("text", text).toString())
                } catch (t: Throwable) {
                    emit(JSONObject().put("type", "chat").put("id", id).put("ok", false).put("error", t.message ?: t.toString()).toString())
                }
            }
        }

        @JavascriptInterface fun llmRelease() { Engine.release() }
        @JavascriptInterface fun modelFit(model: String): String = Engine.fit(this@MainActivity, model).toString()
        @JavascriptInterface fun modelPaths(): String = Engine.knownPaths().toString()
        @JavascriptInterface fun memInfo(): String = Mem.snapshot(this@MainActivity).toString()
        @JavascriptInterface fun unloadVoices() { LocalTts.unloadAll() }

        @JavascriptInterface fun listModels(): String {
            val arr = JSONArray()
            try {
                File(sharedRoot(), "ai-models/llm").listFiles()?.sortedBy { it.name }?.forEach { f ->
                    arr.put(JSONObject().put("name", f.name).put("path", f.absolutePath).put("mb", Mem.sizeMb(f)).put("dir", f.isDirectory))
                }
            } catch (t: Throwable) { }
            return arr.toString()
        }

        @JavascriptInterface fun modelsPath(): String = File(sharedRoot(), "ai-models/llm").absolutePath

        // ---- files ----
        @JavascriptInterface fun fsRoots(): String = FileOps.roots(this@MainActivity).toString()
        @JavascriptInterface fun fsList(path: String): String = FileOps.list(path).toString()

        @JavascriptInterface fun fsCopy(id: String, srcs: String, dst: String) {
            runJob(id, "Copying") { job, tick, say ->
                val out = JSONArray()
                for (s in paths(srcs)) { say("Copying " + s.name + "…"); out.put(FileOps.copyTree(s, File(dst), job, tick).absolutePath) }
                JSONObject().put("paths", out)
            }
        }

        @JavascriptInterface fun fsMove(id: String, srcs: String, dst: String) {
            runJob(id, "Moving") { job, tick, say ->
                val out = JSONArray()
                for (s in paths(srcs)) {
                    if (FileOps.isProtected(this@MainActivity, s)) throw IllegalStateException(s.name + " is a main folder and stays in place.")
                    say("Moving " + s.name + "…"); out.put(FileOps.moveTree(s, File(dst), job, tick).absolutePath)
                }
                JSONObject().put("paths", out)
            }
        }

        @JavascriptInterface fun fsTrash(id: String, srcs: String) {
            runJob(id, "Moving to Trash") { job, tick, say ->
                for (s in paths(srcs)) { say("Moving " + s.name + " to Trash…"); FileOps.toTrash(this@MainActivity, s, job, tick) }
                null
            }
        }

        @JavascriptInterface fun fsDelete(id: String, srcs: String) {
            runJob(id, "Deleting") { _, _, say ->
                for (s in paths(srcs)) {
                    if (FileOps.isProtected(this@MainActivity, s)) throw IllegalStateException(s.name + " is a main folder and stays in place.")
                    say("Deleting " + s.name + "…"); FileOps.deleteTree(s)
                    File(s.parentFile, s.name + ".rrmeta").delete()
                }
                null
            }
        }

        @JavascriptInterface fun fsTrashList(): String = FileOps.trashList(this@MainActivity).toString()

        @JavascriptInterface fun fsRestore(id: String, path: String) {
            runJob(id, "Restoring") { job, tick, _ -> FileOps.restore(this@MainActivity, File(path), job, tick); null }
        }

        @JavascriptInterface fun fsRename(path: String, newName: String): String = try {
            "ok:" + FileOps.rename(this@MainActivity, File(path), newName).absolutePath
        } catch (t: Throwable) { "error: " + (t.message ?: t.toString()) }

        @JavascriptInterface fun fsMkdir(parent: String, name: String): String = try {
            "ok:" + FileOps.mkdir(File(parent), name).absolutePath
        } catch (t: Throwable) { "error: " + (t.message ?: t.toString()) }

        @JavascriptInterface fun fsSize(id: String, path: String) {
            runJob(id, "Measuring") { job, _, _ -> JSONObject().put("bytes", FileOps.sizeOf(File(path), job)) }
        }

        @JavascriptInterface fun fsCancel(id: String) { jobs[id]?.cancel = true }

        @JavascriptInterface fun pickFile(dest: String) {
            runOnUiThread {
                try {
                    pickDest = dest
                    val i = Intent(Intent.ACTION_OPEN_DOCUMENT)
                    i.addCategory(Intent.CATEGORY_OPENABLE)
                    i.type = "*/*"
                    startActivityForResult(i, reqPick)
                } catch (t: Throwable) {
                    emit(modelEvent("error", "Could not open the file picker: " + t, ""))
                }
            }
        }

        @JavascriptInterface fun download(url: String, name: String, dest: String) { downloadUrl(url, name, dest) }

        @JavascriptInterface fun diag(): String = Engine.diag(this@MainActivity) + google.diag() +
            "local voices: " + LocalTts.status().toString() + "\nedge: " + EdgeTts.lastStatus + " (browser version " + EdgeTts.chromium + ")\n" +
            "last audio error: " + (if (audio.lastError.isEmpty()) "none" else audio.lastError) + "\n"
    }
}
