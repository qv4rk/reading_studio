package com.feisttech.readingroom

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Routes a line of text to the right voice engine and plays the result.
 * Google speaks directly. Edge, Piper and Kokoro make an audio file first (in the background, with the next line prepared
 * while the current one plays) and a MediaPlayer plays it.
 */
class AudioHub(private val ctx: Context, private val emit: (String) -> Unit, private val google: GoogleTts) {
    private val main = Handler(Looper.getMainLooper())
    private val cacheDir = File(ctx.cacheDir, "tts")
    private val localEx = Executors.newSingleThreadExecutor()
    private val netEx = Executors.newFixedThreadPool(2)
    @Volatile private var current = ""
    private var mp: MediaPlayer? = null
    private val inflight = ConcurrentHashMap<String, Boolean>()
    @Volatile var lastError = ""
    @Volatile var edgeCalls = 0
    @Volatile var localCalls = 0

    init {
        cacheDir.mkdirs()
        localEx.execute { trim() }
    }

    private fun ev(kind: String, id: String, a: Int = 0, b: Int = 0, msg: String = "", dur: Int = 0): String {
        val o = JSONObject().put("type", "tts").put("ev", kind).put("id", id).put("a", a).put("b", b)
        if (msg.isNotEmpty()) o.put("msg", msg)
        if (dur > 0) o.put("dur", dur)
        return o.toString()
    }

    private fun key(engine: String, voice: String, text: String, rate: Float, pitch: Float): String {
        val d = MessageDigest.getInstance("SHA-1").digest((engine + "|" + voice + "|" + rate + "|" + pitch + "|" + text).toByteArray(Charsets.UTF_8))
        return d.joinToString("") { "%02x".format(it) }
    }

    private fun extFor(engine: String) = if (engine == "edge") "mp3" else "wav"

    private fun trim() {
        try {
            val files = cacheDir.listFiles() ?: return
            var total = files.sumOf { it.length() }
            if (total < 160L * 1048576L) return
            for (f in files.sortedBy { it.lastModified() }) {
                if (total < 100L * 1048576L) break
                total -= f.length()
                f.delete()
            }
        } catch (e: Throwable) {
        }
    }

    /** Makes the audio file for one line. Returns an error text or null. */
    private fun render(engine: String, voice: String, text: String, rate: Float, pitch: Float, out: File): String? {
        return when (engine) {
            "edge" -> {
                edgeCalls++
                val pct = Math.round((rate - 1f) * 100f).coerceIn(-90, 100)
                val hz = Math.round((pitch - 1f) * 120f).coerceIn(-50, 50)
                val r = EdgeTts.synth(text, voice, pct, hz, out)
                if (r.ok) null else r.error
            }
            "piper", "kokoro" -> {
                localCalls++
                LocalTts.synth(engine, voice, text, rate, out)
            }
            else -> "Unknown voice engine: " + engine
        }
    }

    private fun fileFor(engine: String, voice: String, text: String, rate: Float, pitch: Float): File {
        // Pitch does not change Piper or Kokoro output, so it stays out of their cache key.
        val p = if (engine == "edge") pitch else 1f
        return File(cacheDir, key(engine, voice, text, rate, p) + "." + extFor(engine))
    }

    fun speak(id: String, engine: String, voice: String, text: String, rate: Float, pitch: Float) {
        current = id
        AudioFocusHelper.request(ctx)
        if (engine == "google" || engine.isEmpty()) {
            stopPlayer()
            google.speak(id, text, voice, rate, pitch)
            return
        }
        google.stop()
        stopPlayer()
        val f = fileFor(engine, voice, text, rate, pitch)
        if (f.isFile && f.length() > 0) {
            f.setLastModified(System.currentTimeMillis())
            play(id, f)
            return
        }
        val ex = if (engine == "edge") netEx else localEx
        ex.execute {
            if (current != id) return@execute
            val err = render(engine, voice, text, rate, pitch, f)
            if (current != id) return@execute
            if (err != null) {
                lastError = engine + ": " + err
                emit(ev("error", id, -3, 0, err))
            } else {
                play(id, f)
            }
        }
    }

    fun prefetch(engine: String, voice: String, text: String, rate: Float, pitch: Float) {
        if (engine == "google" || engine.isEmpty()) return
        val f = fileFor(engine, voice, text, rate, pitch)
        if (f.isFile || inflight.putIfAbsent(f.name, true) != null) return
        val ex = if (engine == "edge") netEx else localEx
        ex.execute {
            try {
                if (!f.isFile) render(engine, voice, text, rate, pitch, f)
            } finally {
                inflight.remove(f.name)
            }
        }
    }

    private fun play(id: String, f: File) {
        main.post {
            if (current != id) return@post
            try {
                stopPlayerNow()
                val p = MediaPlayer()
                p.setAudioAttributes(AudioAttributes.Builder().setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).setUsage(AudioAttributes.USAGE_MEDIA).build())
                p.setDataSource(f.absolutePath)
                p.setOnCompletionListener { if (current == id) emit(ev("done", id)) }
                p.setOnErrorListener { _, what, extra ->
                    if (current == id) emit(ev("error", id, what, extra, "The audio player could not play the file."))
                    true
                }
                p.prepare()
                mp = p
                p.start()
                emit(ev("start", id, dur = p.duration))
            } catch (t: Throwable) {
                emit(ev("error", id, -4, 0, t.message ?: t.toString()))
            }
        }
    }

    private fun stopPlayerNow() {
        val p = mp
        mp = null
        if (p != null) {
            try { p.stop() } catch (e: Throwable) { }
            try { p.release() } catch (e: Throwable) { }
        }
    }

    private fun stopPlayer() {
        main.post { stopPlayerNow() }
    }

    fun stop() {
        current = ""
        AudioFocusHelper.abandon()
        google.stop()
        stopPlayer()
    }

    /** Saves one line as an audio file at [path]. Google writes WAV; Edge writes MP3; Piper and Kokoro write WAV. */
    fun synthFile(id: String, engine: String, voice: String, text: String, rate: Float, pitch: Float, path: String) {
        if (engine == "google" || engine.isEmpty()) {
            google.synthFile(id, text, voice, rate, pitch, path)
            return
        }
        val ex = if (engine == "edge") netEx else localEx
        ex.execute {
            val out = File(path)
            val err = render(engine, voice, text, rate, pitch, out)
            if (err != null) {
                lastError = engine + ": " + err
                emit(ev("error", id, -3, 0, err))
            } else {
                emit(ev("done", id))
            }
        }
    }

    fun release() {
        stop()
        localEx.shutdown()
        netEx.shutdown()
    }

    fun clearCache(): Long {
        var n = 0L
        cacheDir.listFiles()?.forEach { n += it.length(); it.delete() }
        return n
    }

    fun cacheBytes(): Long = cacheDir.listFiles()?.sumOf { it.length() } ?: 0L
}
