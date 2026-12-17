package com.feisttech.readingroom

import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

class EdgeResult(val ok: Boolean, val bytes: Long, val durationMs: Long, val error: String)

/**
 * Talks to the online Microsoft Edge read-aloud service the same way the open-source edge-tts project does.
 * Needs the internet. The service is not documented by Microsoft, so [chromium] may need a newer number one day.
 */
object EdgeTts {
    const val TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
    @Volatile var chromium = "143.0.3650.75"
    @Volatile var skewSeconds = 0.0
    /** Tests point this at a local server, for example ws://127.0.0.1:9911/edge. */
    @Volatile var wsOverride: String = ""
    @Volatile var lastStatus: String = "not used yet"

    private val hex = "0123456789ABCDEF"

    fun secMsGec(nowMs: Long): String {
        var t = nowMs / 1000.0 + skewSeconds + 11644473600.0
        t -= t % 300.0
        val ticks = (t * 10000000.0).toLong()
        val d = MessageDigest.getInstance("SHA-256").digest((ticks.toString() + TOKEN).toByteArray(Charsets.US_ASCII))
        val sb = StringBuilder()
        for (b in d) {
            sb.append(hex[(b.toInt() shr 4) and 15]).append(hex[b.toInt() and 15])
        }
        return sb.toString()
    }

    private fun major() = chromium.substringBefore('.')

    private fun muid(): String {
        val r = java.security.SecureRandom()
        val b = ByteArray(16)
        r.nextBytes(b)
        val sb = StringBuilder()
        for (x in b) sb.append(hex[(x.toInt() shr 4) and 15]).append(hex[x.toInt() and 15])
        return sb.toString()
    }

    private fun dateString(): String {
        val f = SimpleDateFormat("EEE MMM dd yyyy HH:mm:ss", Locale.US)
        f.timeZone = TimeZone.getTimeZone("UTC")
        return f.format(Date()) + " GMT+0000 (Coordinated Universal Time)"
    }

    fun xmlEscape(s: String): String {
        val sb = StringBuilder()
        for (c in s) {
            val code = c.code
            if (code < 32 && c != '\n' && c != '\t' && c != '\r') { sb.append(' '); continue }
            when (c) {
                '&' -> sb.append("&amp;")
                '<' -> sb.append("&lt;")
                '>' -> sb.append("&gt;")
                '"' -> sb.append("&quot;")
                '\'' -> sb.append("&apos;")
                else -> sb.append(c)
            }
        }
        return sb.toString()
    }

    fun ssml(voice: String, text: String, ratePct: Int, pitchHz: Int): String {
        val rate = (if (ratePct >= 0) "+" else "") + ratePct + "%"
        val pitch = (if (pitchHz >= 0) "+" else "") + pitchHz + "Hz"
        return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>" +
            "<voice name='" + xmlEscape(voice) + "'><prosody pitch='" + pitch + "' rate='" + rate + "' volume='+0%'>" +
            xmlEscape(text) + "</prosody></voice></speak>"
    }

    private fun wsUrl(): String {
        val base = if (wsOverride.isNotEmpty()) wsOverride
        else "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1"
        val sep = if (base.contains('?')) "&" else "?"
        return base + sep + "TrustedClientToken=" + TOKEN + "&ConnectionId=" + UUID.randomUUID().toString().replace("-", "") +
            "&Sec-MS-GEC=" + secMsGec(System.currentTimeMillis()) + "&Sec-MS-GEC-Version=1-" + chromium
    }

    private fun headers(): Map<String, String> {
        val m = LinkedHashMap<String, String>()
        m["Pragma"] = "no-cache"
        m["Cache-Control"] = "no-cache"
        m["Origin"] = "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold"
        m["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" +
            major() + ".0.0.0 Safari/537.36 Edg/" + major() + ".0.0.0"
        m["Accept-Language"] = "en-US,en;q=0.9"
        m["Cookie"] = "muid=" + muid() + ";"
        return m
    }

    private fun parseHttpDate(s: String): Double? {
        return try {
            val f = SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss zzz", Locale.US)
            f.timeZone = TimeZone.getTimeZone("UTC")
            f.parse(s)!!.time / 1000.0
        } catch (e: Exception) {
            null
        }
    }

    /** Saves MP3 audio (24 kHz, mono) for [text] into [out]. */
    fun synth(text: String, voice: String, ratePct: Int, pitchHz: Int, out: File): EdgeResult {
        var lastErr = ""
        for (attempt in 1..2) {
            var ws: WsClient? = null
            try {
                ws = WsClient(wsUrl(), headers(), 20000)
                try {
                    ws.connect()
                } catch (h: WsHandshakeException) {
                    lastStatus = "handshake " + h.status
                    if (h.status == 403 && attempt == 1) {
                        val server = parseHttpDate(h.dateHeader)
                        if (server != null) {
                            skewSeconds += server - (System.currentTimeMillis() / 1000.0 + skewSeconds)
                            lastErr = "The clock was off. Retrying with the server's time."
                            continue
                        }
                    }
                    return EdgeResult(false, 0, 0, "The Edge voice service refused the connection (" + h.status + "). " +
                        (if (h.status == 403) "The service may want a newer browser version number. " else "") + "Detail: " + h.message)
                }
                ws.sendText(
                    "X-Timestamp:" + dateString() + "\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n" +
                        "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"}," +
                        "\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}\r\n"
                )
                ws.sendText(
                    "X-RequestId:" + UUID.randomUUID().toString().replace("-", "") + "\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:" +
                        dateString() + "Z\r\nPath:ssml\r\n\r\n" + ssml(voice, text, ratePct, pitchHz)
                )
                out.parentFile?.mkdirs()
                val tmp = File(out.parentFile, out.name + ".part")
                var total = 0L
                var ended = false
                FileOutputStream(tmp).use { fo ->
                    while (true) {
                        val m = ws.read() ?: break
                        if (m.text != null) {
                            val head = m.text.substringBefore("\r\n\r\n")
                            val path = head.lines().firstOrNull { it.startsWith("Path:") }?.substring(5)?.trim() ?: ""
                            if (path == "turn.end") { ended = true; break }
                        } else if (m.bytes != null && m.bytes.size >= 2) {
                            val hl = ((m.bytes[0].toInt() and 255) shl 8) or (m.bytes[1].toInt() and 255)
                            if (hl + 2 <= m.bytes.size) {
                                val head = String(m.bytes, 2, hl, Charsets.UTF_8)
                                if (head.contains("Path:audio")) {
                                    val n = m.bytes.size - 2 - hl
                                    if (n > 0) { fo.write(m.bytes, 2 + hl, n); total += n }
                                }
                            }
                        }
                    }
                }
                if (total <= 0L) {
                    tmp.delete()
                    lastStatus = "no audio"
                    return EdgeResult(false, 0, 0, if (ended) "The service sent no audio. Check the voice name." else "The connection closed before any audio arrived.")
                }
                if (out.exists()) out.delete()
                tmp.renameTo(out)
                lastStatus = "ok"
                return EdgeResult(true, total, total * 8L * 1000L / 48000L, "")
            } catch (e: Exception) {
                lastErr = e.toString()
                lastStatus = "error"
            } finally {
                try { ws?.close() } catch (e: Exception) { }
            }
        }
        return EdgeResult(false, 0, 0, "Could not reach the Edge voice service. " + lastErr)
    }

    /** Downloads the current Edge voice list (JSON) from the service. */
    fun fetchVoiceList(): String {
        val base = if (wsOverride.isNotEmpty()) wsOverride.replace("ws://", "http://").substringBefore("/edge") + "/voices"
        else "https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list"
        val u = base + "?trustedclienttoken=" + TOKEN + "&Sec-MS-GEC=" + secMsGec(System.currentTimeMillis()) + "&Sec-MS-GEC-Version=1-" + chromium
        val c = URL(u).openConnection() as HttpURLConnection
        c.connectTimeout = 15000
        c.readTimeout = 20000
        c.setRequestProperty("Authority", "speech.platform.bing.com")
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" +
            major() + ".0.0.0 Safari/537.36 Edg/" + major() + ".0.0.0")
        c.setRequestProperty("Accept", "*/*")
        c.setRequestProperty("Cookie", "muid=" + muid() + ";")
        val code = c.responseCode
        if (code != 200) throw IllegalStateException("The voice list answered " + code + ".")
        return c.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
    }
}
