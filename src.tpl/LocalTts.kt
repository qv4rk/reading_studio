package com.feisttech.readingroom

import android.os.Environment
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipInputStream

/** Piper and Kokoro voices that run on the phone's CPU through sherpa-onnx. */
object LocalTts {
    const val BUILT_IN = true
    @Volatile var tokensText: String = ""
    @Volatile var lastError: String = ""

    private class Loaded(val key: String, val tts: OfflineTts, val sampleRate: Int, val approxMb: Long)
    private val pool = LinkedHashMap<String, Loaded>()

    fun shared(): File = File(Environment.getExternalStorageDirectory(), "Scriptorium")
    private fun models(): File = File(shared(), "ai-models")
    fun piperDir(): File = File(models(), "tts")
    fun piperDirs(): List<File> = listOf(File(models(), "tts"), File(models(), "piper"))
    fun piperReady(): File = File(models(), "piper-ready")
    fun kokoroDir(): File = File(models(), "kokoro")
    fun kokoroReady(): File = File(models(), "kokoro-ready")
    fun espeakDir(): File = File(models(), "espeak-ng-data")

    fun espeakOk(): Boolean = File(espeakDir(), "phontab").isFile || File(espeakDir(), "en_dict").isFile

    private fun niceQuality(q: String) = q.replace('_', ' ')

    /** Every Piper voice found under ai-models/piper (a .onnx with its .onnx.json) or already prepared. */
    fun scanPiper(): JSONArray {
        val arr = JSONArray()
        val files = ArrayList<File>()
        for (root in piperDirs()) {
            if (!root.isDirectory) continue
            root.walkTopDown().maxDepth(3).forEach { f ->
            if (f.isFile && f.name.endsWith(".onnx") && !f.name.endsWith(".part")) files.add(f)
            }
        }
        files.sortBy { it.name.lowercase() }
        val seen = HashSet<String>()
        for (f in files) {
            val base = f.name.removeSuffix(".onnx")
            val jf = File(f.parentFile, f.name + ".json")
            val hasJson = jf.isFile
            val ready = File(f.parentFile, "tokens.txt").isFile
            if (!hasJson && !ready) continue
            val key = if (hasJson) base else (f.parentFile?.name ?: base)
            if (!seen.add(key)) continue
            val o = JSONObject()
            o.put("key", key)
            o.put("file", f.absolutePath)
            o.put("mb", f.length() / 1048576L)
            o.put("prepared", File(File(piperReady(), key), "ready.txt").isFile || ready)
            var speakers = 1
            val names = JSONArray()
            if (hasJson) {
                try {
                    val j = MiniJson.obj(jf.readText(Charsets.UTF_8))
                    speakers = ((j["num_speakers"] as? Number) ?: 1).toInt()
                    @Suppress("UNCHECKED_CAST")
                    val sm = j["speaker_id_map"] as? Map<String, Any?>
                    if (sm != null && sm.size > 1) {
                        val inv = arrayOfNulls<String>(speakers.coerceAtLeast(sm.size))
                        for ((n, v) in sm) {
                            val ix = (v as? Number)?.toInt() ?: continue
                            if (ix in inv.indices) inv[ix] = n
                        }
                        for (n in inv) names.put(n ?: "")
                    }
                } catch (e: Exception) {
                }
            }
            o.put("speakers", speakers)
            o.put("speakerNames", names)
            arr.put(o)
        }
        return arr
    }

    class KokoroFiles(val onnx: File, val voices: File, val prepared: Boolean)

    fun findKokoro(): KokoroFiles? {
        val ready = File(kokoroReady(), "ready.txt")
        if (ready.isFile && File(kokoroReady(), "model.onnx").isFile && File(kokoroReady(), "voices.bin").isFile)
            return KokoroFiles(File(kokoroReady(), "model.onnx"), File(kokoroReady(), "voices.bin"), true)
        var onnx: File? = null
        var voices: File? = null
        val roots = listOf(kokoroDir(), models())
        for (r in roots) {
            if (!r.isDirectory) continue
            r.walkTopDown().maxDepth(3).forEach { f ->
                if (!f.isFile) return@forEach
                val n = f.name.lowercase()
                if (onnx == null && n.startsWith("kokoro") && n.endsWith(".onnx")) onnx = f
                if (voices == null && n.startsWith("voices") && (n.endsWith(".bin") || n.endsWith(".npz"))) voices = f
            }
            if (onnx != null && voices != null) break
        }
        val o = onnx
        val v = voices
        return if (o != null && v != null) KokoroFiles(o, v, false) else null
    }

    fun status(): JSONObject {
        val o = JSONObject()
        val k = findKokoro()
        o.put("built", true)
        o.put("espeak", espeakOk())
        o.put("espeakPath", espeakDir().absolutePath)
        o.put("piperFolder", piperDir().absolutePath)
        o.put("kokoroFolder", kokoroDir().absolutePath)
        o.put("kokoroFound", k != null)
        o.put("kokoroPrepared", k?.prepared ?: false)
        o.put("kokoroFile", k?.onnx?.absolutePath ?: "")
        o.put("loaded", pool.size)
        o.put("lastError", lastError)
        return o
    }

    fun downloadEspeak(progress: (String) -> Unit) {
        val dest = models()
        dest.mkdirs()
        val zip = File(dest, "espeak-ng-data.zip.part")
        val c = URL("https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/espeak-ng-data.zip").openConnection() as HttpURLConnection
        c.instanceFollowRedirects = true
        c.connectTimeout = 20000
        c.readTimeout = 30000
        if (c.responseCode !in 200..299) throw IllegalStateException("The download answered " + c.responseCode + ".")
        val size = c.contentLengthLong
        var done = 0L
        var tick = 0L
        c.inputStream.use { ins ->
            FileOutputStream(zip).use { fo ->
                val buf = ByteArray(1 shl 18)
                while (true) {
                    val n = ins.read(buf)
                    if (n < 0) break
                    fo.write(buf, 0, n)
                    done += n
                    val now = System.currentTimeMillis()
                    if (now - tick > 700) { tick = now; progress("Downloading speech data… " + (done / 1048576L) + " of " + (size / 1048576L) + " MB") }
                }
            }
        }
        progress("Unpacking speech data…")
        val base = dest.canonicalPath
        ZipInputStream(zip.inputStream().buffered()).use { zis ->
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
        zip.delete()
        if (!espeakOk()) throw IllegalStateException("The speech data did not unpack correctly.")
    }

    private fun trimPool(maxKeep: Int) {
        while (pool.size > maxKeep) {
            val first = pool.keys.first()
            pool.remove(first)?.tts?.release()
        }
    }

    @Synchronized fun unloadAll() {
        for (l in pool.values) {
            try { l.tts.release() } catch (e: Throwable) { }
        }
        pool.clear()
    }

    fun loadedMb(): Long = pool.values.sumOf { it.approxMb }

    /** Makes sure a Piper voice has its prepared copy, then returns the folder to load from. */
    private fun piperFolder(key: String): File {
        val ready = File(piperReady(), key)
        if (File(ready, "ready.txt").isFile) return ready
        val list = scanPiper()
        for (i in 0 until list.length()) {
            val o = list.getJSONObject(i)
            if (o.getString("key") != key) continue
            val onnx = File(o.getString("file"))
            val dir = onnx.parentFile!!
            if (File(dir, "tokens.txt").isFile && !File(dir, onnx.name + ".json").isFile) return dir
            val js = File(dir, onnx.name + ".json")
            Prep.preparePiper(onnx, js, ready)
            return ready
        }
        throw IllegalStateException("The Piper voice " + key + " was not found in " + piperDir().absolutePath)
    }

    fun prepareKokoroIfNeeded(): File {
        val k = findKokoro() ?: throw IllegalStateException("Kokoro files were not found. Put kokoro-v1.0.int8.onnx and voices-v1.0.bin in " + kokoroDir().absolutePath)
        if (k.prepared) return kokoroReady()
        if (tokensText.isBlank()) throw IllegalStateException("The Kokoro token table is missing from the app.")
        val out = kokoroReady()
        if (k.voices.name.lowercase().endsWith(".npz") || k.voices.name.lowercase().startsWith("voices-")) {
            Prep.prepareKokoro(k.onnx, k.voices, tokensText, out)
        } else {
            throw IllegalStateException("Unsupported Kokoro voices file: " + k.voices.name)
        }
        return out
    }

    fun kokoroLang(speaker: String): String = when (speaker.firstOrNull()) {
        'b' -> "en-gb"
        'e' -> "es"
        'f' -> "fr-fr"
        'h' -> "hi"
        'i' -> "it"
        'p' -> "pt-br"
        else -> "en-us"
    }

    private fun getPiper(key: String): Loaded {
        val k = "piper:" + key
        pool[k]?.let { pool.remove(k); pool[k] = it; return it }
        if (!espeakOk()) throw IllegalStateException("Speech data (espeak-ng-data) is missing. Open Settings > Voices and tap Get speech data.")
        val dir = piperFolder(key)
        val model = if (File(dir, "model.onnx").isFile) File(dir, "model.onnx") else dir.listFiles { f -> f.name.endsWith(".onnx") }?.firstOrNull() ?: throw IllegalStateException("No model file in " + dir.absolutePath)
        var noise = 0.667f
        var noiseW = 0.8f
        var length = 1.0f
        val onnxJson = scanPiper().let { arr ->
            var f: File? = null
            for (i in 0 until arr.length()) if (arr.getJSONObject(i).getString("key") == key) f = File(arr.getJSONObject(i).getString("file") + ".json")
            f
        }
        if (onnxJson != null && onnxJson.isFile) {
            try {
                @Suppress("UNCHECKED_CAST")
                val inf = MiniJson.obj(onnxJson.readText(Charsets.UTF_8))["inference"] as? Map<String, Any?>
                noise = liveNoiseScale ?: ((inf?.get("noise_scale") as? Number) ?: 0.667).toFloat()
                noiseW = liveNoiseW ?: ((inf?.get("noise_w") as? Number) ?: 0.8).toFloat()
                length = liveLengthScale ?: ((inf?.get("length_scale") as? Number) ?: 1.0).toFloat()
            } catch (e: Exception) {
            }
        }
        val data = if (File(dir, "espeak-ng-data").isDirectory) File(dir, "espeak-ng-data") else espeakDir()
        val cfg = OfflineTtsConfig(
            model = OfflineTtsModelConfig(
                vits = OfflineTtsVitsModelConfig(
                    model = model.absolutePath, tokens = File(dir, "tokens.txt").absolutePath, dataDir = data.absolutePath,
                    noiseScale = noise, noiseScaleW = noiseW, lengthScale = length
                ),
                numThreads = 2, debug = false, provider = "cpu"
            )
        )
        val tts = OfflineTts(null, cfg)
        trimPool(2)
        val l = Loaded(k, tts, tts.sampleRate(), model.length() / 1048576L * 2)
        pool[k] = l
        return l
    }

    private fun getKokoro(lang: String): Loaded {
        val k = "kokoro:" + lang
        pool[k]?.let { pool.remove(k); pool[k] = it; return it }
        if (!espeakOk()) throw IllegalStateException("Speech data (espeak-ng-data) is missing. Open Settings > Voices and tap Get speech data.")
        val dir = prepareKokoroIfNeeded()
        // Only one Kokoro model at a time: it is large.
        for (key in pool.keys.filter { it.startsWith("kokoro:") }) pool.remove(key)?.tts?.release()
        val cfg = OfflineTtsConfig(
            model = OfflineTtsModelConfig(
                kokoro = OfflineTtsKokoroModelConfig(
                    model = File(dir, "model.onnx").absolutePath, voices = File(dir, "voices.bin").absolutePath,
                    tokens = File(dir, "tokens.txt").absolutePath, dataDir = espeakDir().absolutePath, lang = lang
                ),
                numThreads = 4, debug = false, provider = "cpu"
            )
        )
        val tts = OfflineTts(null, cfg)
        trimPool(2)
        val l = Loaded(k, tts, tts.sampleRate(), File(dir, "model.onnx").length() / 1048576L * 2)
        pool[k] = l
        return l
    }

    private fun writeWav(f: File, samples: FloatArray, sr: Int) {
        f.parentFile?.mkdirs()
        val tmp = File(f.parentFile, f.name + ".part")
        FileOutputStream(tmp).use { fo ->
            val n = samples.size
            val data = ByteArray(n * 2)
            for (i in 0 until n) {
                val v = (samples[i].coerceIn(-1f, 1f) * 32767f).toInt()
                data[2 * i] = (v and 255).toByte()
                data[2 * i + 1] = ((v shr 8) and 255).toByte()
            }
            fun le(v: Int) = byteArrayOf((v and 255).toByte(), ((v shr 8) and 255).toByte(), ((v shr 16) and 255).toByte(), ((v shr 24) and 255).toByte())
            fo.write("RIFF".toByteArray()); fo.write(le(36 + data.size)); fo.write("WAVEfmt ".toByteArray())
            fo.write(le(16)); fo.write(byteArrayOf(1, 0, 1, 0)); fo.write(le(sr)); fo.write(le(sr * 2)); fo.write(byteArrayOf(2, 0, 16, 0))
            fo.write("data".toByteArray()); fo.write(le(data.size)); fo.write(data)
        }
        if (f.exists()) f.delete()
        tmp.renameTo(f)
    }

    /** voice is "key" or "key#speaker" for Piper and the speaker name (af_heart) for Kokoro. Returns an error text or null. */
    @Synchronized fun synth(engine: String, voice: String, text: String, speed: Float, out: File): String? {
        return try {
            if (engine == "piper") {
                val key = voice.substringBefore('#')
                val sid = voice.substringAfter('#', "0").toIntOrNull() ?: 0
                val l = getPiper(key)
                val a = l.tts.generate(text, sid, speed)
                if (a.samples.isEmpty()) return "The voice produced no sound for this line."
                writeWav(out, a.samples, a.sampleRate)
            } else {
                val info = prepareKokoroIfNeeded()
                val names = File(info, "ready.txt").readLines().filter { it.isNotBlank() }
                val sid = names.indexOf(voice)
                if (sid < 0) return "The Kokoro voice " + voice + " is not in this voices file."
                val l = getKokoro(kokoroLang(voice))
                val a = l.tts.generate(text, sid, speed)
                if (a.samples.isEmpty()) return "The voice produced no sound for this line."
                writeWav(out, a.samples, a.sampleRate)
            }
            lastError = ""
            null
        } catch (t: Throwable) {
            lastError = t.message ?: t.toString()
            lastError
        }
    }

    @Volatile var liveNoiseScale: Float? = null
    @Volatile var liveNoiseW: Float? = null
    @Volatile var liveLengthScale: Float? = null
    fun setLiveParams(noise: Float?, noiseW: Float?, length: Float?) {
        liveNoiseScale = noise; liveNoiseW = noiseW; liveLengthScale = length
        unloadAll()
    }
    fun readVoiceJson(key: String): String {
        val list = scanPiper()
        for (i in 0 until list.length()) {
            val o = list.getJSONObject(i)
            if (o.getString("key") == key) {
                val jf = File(o.getString("file") + ".json")
                if (jf.isFile) return jf.readText(Charsets.UTF_8)
            }
        }
        return "{}"
    }
}
