package com.feisttech.readingroom

import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataInputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.net.ssl.SSLSocketFactory

class WsHandshakeException(val status: Int, val dateHeader: String, msg: String) : Exception(msg)

/** One message from the server: text frames carry [text], binary frames carry [bytes]. */
class WsMessage(val text: String?, val bytes: ByteArray?)

/**
 * A small WebSocket client (RFC 6455) over a plain or TLS socket.
 * It exists because Android's WebView cannot set the headers the Edge speech service checks.
 */
class WsClient(private val url: String, private val headers: Map<String, String>, private val timeoutMs: Int = 20000) : Closeable {
    private var sock: Socket? = null
    private var ins: DataInputStream? = null
    private var out: OutputStream? = null
    private val rnd = SecureRandom()

    fun connect() {
        val u = URI(url)
        val tls = u.scheme.equals("wss", true)
        val port = if (u.port > 0) u.port else if (tls) 443 else 80
        val path = (u.rawPath ?: "/").ifEmpty { "/" } + (if (u.rawQuery != null) "?" + u.rawQuery else "")
        val raw = Socket()
        raw.connect(InetSocketAddress(u.host, port), timeoutMs)
        raw.soTimeout = timeoutMs
        val s: Socket = if (tls) (SSLSocketFactory.getDefault() as SSLSocketFactory).createSocket(raw, u.host, port, true) else raw
        if (s is javax.net.ssl.SSLSocket) s.startHandshake()
        sock = s
        ins = DataInputStream(s.getInputStream().buffered())
        out = s.getOutputStream()
        val keyBytes = ByteArray(16)
        rnd.nextBytes(keyBytes)
        val key = Base64.getEncoder().encodeToString(keyBytes)
        val sb = StringBuilder()
        sb.append("GET ").append(path).append(" HTTP/1.1\r\n")
        sb.append("Host: ").append(u.host).append("\r\n")
        sb.append("Upgrade: websocket\r\nConnection: Upgrade\r\n")
        sb.append("Sec-WebSocket-Key: ").append(key).append("\r\n")
        sb.append("Sec-WebSocket-Version: 13\r\n")
        for ((k, v) in headers) sb.append(k).append(": ").append(v).append("\r\n")
        sb.append("\r\n")
        out!!.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
        out!!.flush()
        val head = readHead(ins!!)
        val lines = head.split("\r\n")
        val status = lines[0].split(" ").getOrNull(1)?.toIntOrNull() ?: 0
        val hm = HashMap<String, String>()
        for (l in lines.drop(1)) {
            val ix = l.indexOf(':')
            if (ix > 0) hm[l.substring(0, ix).trim().lowercase()] = l.substring(ix + 1).trim()
        }
        if (status != 101) throw WsHandshakeException(status, hm["date"] ?: "", "The server answered " + lines[0])
        val want = Base64.getEncoder().encodeToString(
            MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray())
        )
        if (hm["sec-websocket-accept"] != want) throw IllegalStateException("The server did not confirm the WebSocket upgrade.")
    }

    private fun readHead(i: InputStream): String {
        val bo = ByteArrayOutputStream()
        var last4 = 0
        while (true) {
            val b = i.read()
            if (b < 0) throw IllegalStateException("The connection closed during the handshake.")
            bo.write(b)
            last4 = (last4 shl 8) or b
            if (last4 == 0x0D0A0D0A) break
            if (bo.size() > 16384) throw IllegalStateException("The handshake reply is too long.")
        }
        return bo.toString("ISO-8859-1").trimEnd()
    }

    private fun sendFrame(opcode: Int, payload: ByteArray) {
        val o = out ?: throw IllegalStateException("Not connected.")
        val bo = ByteArrayOutputStream()
        bo.write(0x80 or opcode)
        val n = payload.size
        when {
            n < 126 -> bo.write(0x80 or n)
            n < 65536 -> { bo.write(0x80 or 126); bo.write(n shr 8); bo.write(n and 255) }
            else -> {
                bo.write(0x80 or 127)
                for (k in 7 downTo 0) bo.write(((n.toLong() shr (8 * k)) and 255L).toInt())
            }
        }
        val mask = ByteArray(4)
        rnd.nextBytes(mask)
        bo.write(mask)
        val m = ByteArray(n)
        for (k in 0 until n) m[k] = (payload[k].toInt() xor mask[k % 4].toInt()).toByte()
        bo.write(m)
        synchronized(o) {
            o.write(bo.toByteArray())
            o.flush()
        }
    }

    fun sendText(s: String) = sendFrame(1, s.toByteArray(Charsets.UTF_8))

    /** Returns the next complete message, or null when the server closed the connection. */
    fun read(): WsMessage? {
        val i = ins ?: return null
        var msgOp = 0
        val acc = ByteArrayOutputStream()
        while (true) {
            val b0 = i.read()
            if (b0 < 0) return null
            val b1 = i.read()
            if (b1 < 0) return null
            val fin = (b0 and 0x80) != 0
            val op = b0 and 0x0F
            val masked = (b1 and 0x80) != 0
            var len = (b1 and 0x7F).toLong()
            if (len == 126L) len = ((i.read() shl 8) or i.read()).toLong()
            else if (len == 127L) {
                len = 0
                for (k in 0 until 8) len = (len shl 8) or i.read().toLong()
            }
            val mk = ByteArray(4)
            if (masked) i.readFully(mk)
            if (len > 64L * 1024 * 1024) throw IllegalStateException("A message was larger than 64 MB.")
            val data = ByteArray(len.toInt())
            i.readFully(data)
            if (masked) for (k in data.indices) data[k] = (data[k].toInt() xor mk[k % 4].toInt()).toByte()
            when (op) {
                8 -> {
                    try { sendFrame(8, ByteArray(0)) } catch (e: Exception) { }
                    return null
                }
                9 -> { sendFrame(10, data); continue }
                10 -> continue
                0, 1, 2 -> {
                    if (op != 0) msgOp = op
                    acc.write(data)
                    if (fin) {
                        val all = acc.toByteArray()
                        return if (msgOp == 1) WsMessage(String(all, Charsets.UTF_8), null) else WsMessage(null, all)
                    }
                }
            }
        }
    }

    override fun close() {
        try { sendFrame(8, ByteArray(0)) } catch (e: Exception) { }
        try { sock?.close() } catch (e: Exception) { }
    }
}
