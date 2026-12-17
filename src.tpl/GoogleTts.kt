package com.feisttech.readingroom

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** Android's speech service, bound to Google's engine when it is installed. Reports word positions for highlighting. */
class GoogleTts(private val appCtx: Context, private val emit: (String) -> Unit) : TextToSpeech.OnInitListener {
    companion object {
        const val PKG = "com.google.android.tts"
    }

    private var tts: TextToSpeech? = null
    @Volatile var ready = false
    @Volatile var lastErr = ""
    @Volatile var engineUsed = ""
    private var triedDefault = false

    init {
        start(PKG)
    }

    private fun start(pkg: String?) {
        try {
            tts = if (pkg == null) TextToSpeech(appCtx, this) else TextToSpeech(appCtx, this, pkg)
            engineUsed = pkg ?: "system default"
        } catch (t: Throwable) {
            lastErr = t.toString()
        }
    }

    private fun ev(kind: String, id: String?, a: Int, b: Int, msg: String = ""): String {
        val o = JSONObject().put("type", "tts").put("ev", kind).put("id", id ?: "").put("a", a).put("b", b)
        if (msg.isNotEmpty()) o.put("msg", msg)
        return o.toString()
    }

    override fun onInit(status: Int) {
        val t = tts
        if (status != TextToSpeech.SUCCESS || t == null) {
            lastErr = "TextToSpeech init status " + status + " for " + engineUsed
            if (!triedDefault) {
                triedDefault = true
                try { t?.shutdown() } catch (e: Throwable) { }
                start(null)
                return
            }
            ready = false
        } else {
            ready = true
            t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) { emit(ev("start", utteranceId, 0, 0)) }
                override fun onDone(utteranceId: String?) { emit(ev("done", utteranceId, 0, 0)) }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) { emit(ev("error", utteranceId, 0, 0, "The Google voice reported an error.")) }
                override fun onError(utteranceId: String?, errorCode: Int) { emit(ev("error", utteranceId, errorCode, 0, "The Google voice reported error " + errorCode + ".")) }
                override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) { emit(ev("range", utteranceId, start, end)) }
            })
        }
        emit(JSONObject().put("type", "tts").put("ev", "ready").put("ok", ready).toString())
    }

    private fun qName(q: Int) = when (q) { 500 -> "very high"; 400 -> "high"; 300 -> "normal"; 200 -> "low"; 100 -> "very low"; else -> q.toString() }
    private fun lName(q: Int) = when (q) { 500 -> "very high"; 400 -> "high"; 300 -> "normal"; 200 -> "low"; 100 -> "very low"; else -> q.toString() }

    fun enginesJson(): JSONArray {
        val arr = JSONArray()
        try {
            val t = tts
            val def = t?.defaultEngine ?: ""
            t?.engines?.forEach { e ->
                arr.put(JSONObject().put("pkg", e.name).put("label", e.label).put("default", e.name == def).put("used", e.name == engineUsed))
            }
        } catch (t: Throwable) {
            lastErr = t.toString()
        }
        return arr
    }

    fun voicesJson(): String {
        val arr = JSONArray()
        try {
            val vs = tts?.voices
            if (vs != null) {
                for (v in vs) {
                    val feats = JSONArray()
                    v.features?.sorted()?.forEach { feats.put(it) }
                    arr.put(
                        JSONObject()
                            .put("name", v.name)
                            .put("lang", v.locale.toLanguageTag())
                            .put("langName", v.locale.getDisplayName(java.util.Locale.ENGLISH))
                            .put("q", v.quality).put("qName", qName(v.quality))
                            .put("latency", lName(v.latency))
                            .put("net", v.isNetworkConnectionRequired)
                            .put("features", feats)
                    )
                }
            }
        } catch (t: Throwable) {
            lastErr = t.toString()
        }
        return arr.toString()
    }

    private fun apply(voice: String, rate: Float, pitch: Float) {
        val t = tts ?: return
        if (voice.isNotEmpty()) {
            val v = t.voices?.firstOrNull { it.name == voice }
            if (v != null) t.setVoice(v)
        }
        t.setSpeechRate(rate)
        t.setPitch(pitch)
    }

    fun speak(id: String, text: String, voice: String, rate: Float, pitch: Float) {
        val t = tts
        if (t == null || !ready) { emit(ev("error", id, -1, 0, "The Google speech engine is not ready. " + lastErr)); return }
        try {
            apply(voice, rate, pitch)
            val r = t.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
            if (r != TextToSpeech.SUCCESS) emit(ev("error", id, r, 0, "The speech engine refused the text."))
        } catch (e: Throwable) {
            lastErr = e.toString()
            emit(ev("error", id, -2, 0, lastErr))
        }
    }

    fun synthFile(id: String, text: String, voice: String, rate: Float, pitch: Float, path: String) {
        val t = tts
        if (t == null || !ready) { emit(ev("error", id, -1, 0, "The Google speech engine is not ready. " + lastErr)); return }
        try {
            apply(voice, rate, pitch)
            val f = File(path)
            f.parentFile?.mkdirs()
            val r = t.synthesizeToFile(text, null, f, id)
            if (r != TextToSpeech.SUCCESS) emit(ev("error", id, r, 0, "The speech engine could not save the file."))
        } catch (e: Throwable) {
            lastErr = e.toString()
            emit(ev("error", id, -2, 0, lastErr))
        }
    }

    fun stop() { try { tts?.stop() } catch (e: Throwable) { } }

    fun shutdown() {
        try { tts?.stop(); tts?.shutdown() } catch (e: Throwable) { }
    }

    fun diag(): String {
        val n = try { tts?.voices?.size ?: 0 } catch (e: Throwable) { 0 }
        return "google engine: " + engineUsed + " | ready: " + ready + " | voices: " + n + " | last error: " + (if (lastErr.isEmpty()) "none" else lastErr) + "\n"
    }
}
