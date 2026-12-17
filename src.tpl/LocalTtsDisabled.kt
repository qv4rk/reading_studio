package com.feisttech.readingroom

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** Used when the sherpa-onnx files could not be fetched at build time. Same surface as LocalTts. */
object LocalTts {
    const val BUILT_IN = false
    @Volatile var tokensText: String = ""
    @Volatile var lastError: String = "This build was made without the on-device speech engine. Run the build script again with internet access."

    fun scanPiper(): JSONArray = JSONArray()
    fun status(): JSONObject = JSONObject().put("built", false).put("lastError", lastError).put("espeak", false).put("kokoroFound", false)
    fun downloadEspeak(progress: (String) -> Unit) { throw IllegalStateException(lastError) }
    fun unloadAll() {}
    fun loadedMb(): Long = 0L
    fun synth(engine: String, voice: String, text: String, speed: Float, out: File): String? = lastError
    fun kokoroLang(speaker: String): String = "en-us"
}
