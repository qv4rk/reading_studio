package com.feisttech.readingroom

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import org.json.JSONObject

/** Hands-free voice input (mic -> text) for the Qwen Voice Chat Room. */
class SpeechInputBridge(private val act: Activity, private val emit: (String) -> Unit) {
    private var sr: SpeechRecognizer? = null

    fun start() {
        act.runOnUiThread {
            if (!SpeechRecognizer.isRecognitionAvailable(act)) {
                emit(JSONObject().put("type", "stt").put("final", true).put("error", "Speech recognition unavailable").toString())
                return@runOnUiThread
            }
            if (sr == null) {
                sr = SpeechRecognizer.createSpeechRecognizer(act).apply {
                    setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(p: Bundle?) {}
                        override fun onBeginningOfSpeech() {}
                        override fun onRmsChanged(v: Float) {}
                        override fun onBufferReceived(b: ByteArray?) {}
                        override fun onEndOfSpeech() {}
                        override fun onError(e: Int) {
                            emit(JSONObject().put("type", "stt").put("final", true).put("error", "err_$e").toString())
                        }
                        override fun onResults(b: Bundle?) {
                            val txt = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
                            emit(JSONObject().put("type", "stt").put("final", true).put("text", txt).toString())
                        }
                        override fun onPartialResults(b: Bundle?) {
                            val txt = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
                            emit(JSONObject().put("type", "stt").put("final", false).put("text", txt).toString())
                        }
                        override fun onEvent(t: Int, b: Bundle?) {}
                    })
                }
            }
            val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            }
            sr?.startListening(i)
        }
    }

    fun stop() {
        act.runOnUiThread { try { sr?.stopListening() } catch (_: Throwable) {} }
    }

    fun destroy() {
        act.runOnUiThread { try { sr?.destroy() } catch (_: Throwable) {}; sr = null }
    }
}
