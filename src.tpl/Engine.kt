package com.feisttech.readingroom

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Environment
import android.os.IBinder
import android.system.Os
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
//IMPORTS//

class ModelTooBig(msg: String) : IllegalStateException(msg)

/** Runs the Qwen model on the phone's NPU through the GenieX SDK. Loaded only while tagging. */
object Engine {
    @Volatile var ready = false
    @Volatile var lastError = ""
    @Volatile var loadedName = ""
    @Volatile var genError = ""
    @Volatile var lastPromptChars = 0
    @Volatile var selected = ""
    private var llm: LlmWrapper? = null
    private val lock = Mutex()
    private val chipsets = listOf("Samsung Galaxy S25", "Samsung Galaxy S25 Ultra", "SM8750")

    val known = listOf(
        Triple("ai-hub-models/Qwen3-4B-Instruct-2507", "Qwen3 4B Instruct", 4500L),
        Triple("ai-hub-models/Qwen3-1.7B", "Qwen3 1.7B", 2000L),
        Triple("ai-hub-models/Qwen3-0.6B", "Qwen3 0.6B", 900L)
    )

    fun init(ctx: Context) {
        val dir = ctx.applicationInfo.nativeLibraryDir
        try {
            Os.setenv("ADSP_LIBRARY_PATH", dir + ";/vendor/lib/rfsa/adsp;/vendor/dsp/cdsp;/system/lib/rfsa/adsp", true)
        } catch (t: Throwable) {
        }
        try {
            GenieXSdk.getInstance().init(ctx.applicationContext)
            ready = true
        } catch (t: Throwable) {
            lastError = "SDK init: " + t.toString()
        }
    }

    fun freeMb(ctx: Context): Long = Mem.availMb(ctx)

    /** Where the SDK keeps the models it downloaded itself. Empty when a model was never downloaded. */
    fun knownPaths(): JSONArray {
        val arr = JSONArray()
        for ((hub, label, mb) in known) {
            val o = JSONObject().put("name", hub).put("label", label).put("fallbackMb", mb)
            try {
                val p = kotlinx.coroutines.runBlocking { ModelManagerWrapper.getPaths(hub) }
                if (p != null) {
                    val f = File(p.model_path)
                    o.put("path", f.absolutePath).put("exists", f.exists()).put("dir", f.isDirectory)
                    o.put("mb", if (f.exists()) Mem.sizeMb(if (f.isDirectory) f else f.parentFile ?: f) else 0L)
                    o.put("folder", (if (f.isDirectory) f else f.parentFile ?: f).absolutePath)
                } else {
                    o.put("path", "").put("exists", false)
                }
            } catch (t: Throwable) {
                o.put("path", "").put("exists", false).put("error", t.toString())
            }
            arr.put(o)
        }
        return arr
    }

    fun fit(ctx: Context, name: String): JSONObject {
        var files: File? = null
        var fallback = 3000L
        if (name.startsWith("manual:")) {
            val f = File(name.substring(7))
            files = if (f.isDirectory) f else f.parentFile?.takeIf { ((it.listFiles()?.size ?: 0) > 1) } ?: f
        } else {
            for ((hub, _, mb) in known) if (hub == name) {
                fallback = mb
                try {
                    val p = kotlinx.coroutines.runBlocking { ModelManagerWrapper.getPaths(hub) }
                    if (p != null) { val f = File(p.model_path); files = if (f.isDirectory) f else f.parentFile }
                } catch (t: Throwable) {
                }
            }
        }
        val need = Mem.needMb(files, fallback)
        val avail = Mem.availMb(ctx)
        return JSONObject().put("needMb", need).put("availMb", avail).put("ok", avail >= need)
    }

    suspend fun ensureLoaded(ctx: Context, name: String, force: Boolean, say: (String) -> Unit) {
        lock.withLock {
            selected = name
            if (llm != null && loadedName == name) return
            releaseNow()
            if (!ready) throw IllegalStateException("The model engine did not start. " + lastError)
            // Voice engines give their memory back before the model loads.
            LocalTts.unloadAll()
            if (!force) {
                val f = fit(ctx, name)
                if (!f.getBoolean("ok")) {
                    throw ModelTooBig(
                        "This model needs about " + f.getLong("needMb") + " MB free and the phone has " + f.getLong("availMb") +
                            " MB. Close other apps, pick a lighter model, or try anyway."
                    )
                }
            }
            if (name.startsWith("manual:")) {
                val mp = name.substring(7)
                if (!File(mp).exists()) throw IllegalStateException("The model was not found at " + mp)
                say("Loading the model from " + mp + "… " + freeMb(ctx) + " MB of memory free")
                llm = buildLlm(mp)
                loadedName = name
                return
            }
            var have = false
            try {
                have = ModelManagerWrapper.getPaths(name) != null
            } catch (t: Throwable) {
            }
            if (!have) {
                say("Downloading the model. This happens once.")
                var ok = false
                var lastErr = ""
                outer@ for (round in 1..2) {
                    for (c in chipsets) {
                        val input = ModelPullInput(model_name = name, hub = HubSource.AUTO, chipset = c)
                        var done = false
                        var lastTick = 0L
                        try {
                            ModelManagerWrapper.pullFlow(input).collect { ev ->
                                when (ev) {
                                    is ModelManagerWrapper.PullEvent.Progress -> {
                                        val now = System.currentTimeMillis()
                                        if (now - lastTick > 1500) {
                                            lastTick = now
                                            var d = 0L
                                            var t = 0L
                                            Regex("downloaded_bytes=(\\d+), total_bytes=(\\d+)").findAll(ev.toString()).forEach { m ->
                                                d += m.groupValues[1].toLong()
                                                t += m.groupValues[2].toLong()
                                            }
                                            if (t > 0) say("Downloading the model… " + (100L * d / t) + "%")
                                        }
                                    }
                                    ModelManagerWrapper.PullEvent.Completed -> { done = true }
                                    is ModelManagerWrapper.PullEvent.Error -> { lastErr = ev.toString() }
                                    else -> {}
                                }
                            }
                        } catch (t: Throwable) {
                            lastErr = t.toString()
                        }
                        if (done) {
                            ok = true
                            break@outer
                        }
                    }
                    if (!ok) delay(4000)
                }
                if (!ok) throw IllegalStateException("The download did not finish. " + lastErr.take(200))
            }
            val paths = ModelManagerWrapper.getPaths(name)
                ?: throw IllegalStateException("The model files were not found after the download.")
            say("Loading the model… " + freeMb(ctx) + " MB of memory free")
            llm = buildLlm(paths.model_path)
            loadedName = name
        }
    }

    private suspend fun buildLlm(path: String): LlmWrapper {
        return LlmWrapper.builder()
            .llmCreateInput(
                LlmCreateInput(
                    model_path = path,
                    config = ModelConfig(nCtx = 0),
                    runtime_id = "qairt",
                    compute_unit = null,
                )
            )
            .build()
            .getOrThrow()
    }

    suspend fun chat(system: String, user: String, maxTokens: Int): String {
        return lock.withLock {
            lastPromptChars = system.length + user.length
            try {
                val l = llm ?: throw IllegalStateException("The model is not loaded.")
                val msgs = arrayListOf(ChatMessage("system", system), ChatMessage("user", user))
                val t = l.applyChatTemplate(msgs.toTypedArray(), null, false).getOrThrow()
                val sb = StringBuilder()
                var err = ""
                l.generateStreamFlow(t.formattedText, GenerationConfig(maxTokens = maxTokens)).collect { r ->
                    when (r) {
                        is LlmStreamResult.Token -> { sb.append(r.text) }
                        is LlmStreamResult.Error -> { err = r.throwable.toString() }
                        else -> {}
                    }
                }
                if (err.isNotEmpty()) genError = err
                if (sb.isEmpty() && err.isNotEmpty()) throw IllegalStateException(err)
                sb.toString()
            } catch (t: Throwable) {
                genError = t.toString()
                throw t
            }
        }
    }

    private fun releaseNow() {
        val o: Any? = llm
        llm = null
        loadedName = ""
        if (o == null) return
        for (n in arrayOf("close", "destroy", "release")) {
            try {
                o.javaClass.getMethod(n).invoke(o)
                return
            } catch (e: Throwable) {
            }
        }
    }

    fun release() {
        releaseNow()
    }

    fun diag(ctx: Context): String {
        val soc = if (Build.VERSION.SDK_INT >= 31) Build.SOC_MANUFACTURER + " " + Build.SOC_MODEL else "n/a"
        val sb = StringBuilder()
        sb.append("Reading Room diagnostics (Reading Room v3.0.0)\n")
        sb.append(Build.MANUFACTURER + " " + Build.MODEL + " | soc " + soc + " | Android " + Build.VERSION.RELEASE + "\n")
        sb.append("model engine ready: " + ready + " | model loaded now: " + (if (loadedName.isEmpty()) "none (released after each run)" else loadedName) + "\n")
        sb.append("model selected in the last run: " + (if (selected.isEmpty()) "none yet" else selected) + "\n")
        sb.append("memory: " + Mem.snapshot(ctx).toString() + "\n")
        sb.append("last engine error: " + (if (lastError.isEmpty()) "none" else lastError) + "\n")
        sb.append("last generation error: " + (if (genError.isEmpty()) "none" else genError) + "\n")
        sb.append("last prompt size: " + lastPromptChars + " characters\n")
        val all = if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager() else false
        sb.append("all files access: " + all + "\n")
        val md = File(Environment.getExternalStorageDirectory(), "Scriptorium/ai-models/llm")
        sb.append("models folder: " + md.absolutePath + " | exists: " + md.isDirectory + "\n")
        try {
            md.listFiles()?.take(30)?.forEach { f ->
                sb.append("  " + f.name + (if (f.isDirectory) "/" else "") + "  " + Mem.sizeMb(f) + " MB\n")
            }
        } catch (t: Throwable) {
            sb.append("  could not list the folder: " + t + "\n")
        }
        sb.append("SDK model store: " + knownPaths().toString() + "\n")
        return sb.toString()
    }
}

/** Keeps reading and model work alive when the screen is off. */
class KeepAliveService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel("readingroom", "Reading Room", NotificationManager.IMPORTANCE_LOW))
        val n = Notification.Builder(this, "readingroom")
            .setContentTitle("Reading Room")
            .setContentText("Reading aloud or working on a story")
            .setSmallIcon(android.R.drawable.stat_sys_headset)
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK or ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(2, n)
        }
        return START_NOT_STICKY
    }
}
