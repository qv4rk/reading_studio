package com.feisttech.readingroom

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.zip.ZipFile

/**
 * Turns Piper and Kokoro files into the layout the on-device speech engine (sherpa-onnx) loads.
 * The originals stay untouched; the prepared copies go into a separate folder.
 */
object Prep {
    private fun varint(bo: ByteArrayOutputStream, v0: Int) {
        var v = v0
        while (v >= 0x80) { bo.write((v and 0x7F) or 0x80); v = v ushr 7 }
        bo.write(v)
    }

    /** Protobuf bytes for ONNX ModelProto.metadata_props (field 14) entries. Appending them to the file is valid protobuf. */
    fun metadataBytes(meta: Map<String, String>): ByteArray {
        val out = ByteArrayOutputStream()
        for ((k, v) in meta) {
            val kb = k.toByteArray(Charsets.UTF_8)
            val vb = v.toByteArray(Charsets.UTF_8)
            val e = ByteArrayOutputStream()
            e.write(0x0A); varint(e, kb.size); e.write(kb)
            e.write(0x12); varint(e, vb.size); e.write(vb)
            val eb = e.toByteArray()
            out.write(0x72); varint(out, eb.size); out.write(eb)
        }
        return out.toByteArray()
    }

    fun copyWithMetadata(src: File, dst: File, meta: Map<String, String>) {
        dst.parentFile?.mkdirs()
        val tmp = File(dst.parentFile, dst.name + ".part")
        FileInputStream(src).use { fi ->
            FileOutputStream(tmp).use { fo ->
                val buf = ByteArray(1 shl 20)
                while (true) {
                    val n = fi.read(buf)
                    if (n < 0) break
                    fo.write(buf, 0, n)
                }
                fo.write(metadataBytes(meta))
            }
        }
        if (dst.exists()) dst.delete()
        if (!tmp.renameTo(dst)) throw IllegalStateException("Could not finish writing " + dst.name)
    }

    class PiperInfo(val dir: File, val sampleRate: Int, val speakers: Int, val noise: Float, val noiseW: Float, val length: Float)

    /** [onnx] is a voice such as en_US-amy-medium.onnx with en_US-amy-medium.onnx.json beside it. */
    @Suppress("UNCHECKED_CAST")
    fun preparePiper(onnx: File, json: File, outDir: File): PiperInfo {
        val j = MiniJson.obj(json.readText(Charsets.UTF_8))
        val idMap = j["phoneme_id_map"] as? Map<String, Any?> ?: throw IllegalStateException("The voice file has no phoneme_id_map.")
        val audio = j["audio"] as? Map<String, Any?>
        val sr = ((audio?.get("sample_rate") as? Number) ?: 22050).toInt()
        val ns = ((j["num_speakers"] as? Number) ?: 1).toInt()
        val esp = (j["espeak"] as? Map<String, Any?>)?.get("voice") as? String ?: "en-us"
        val inf = j["inference"] as? Map<String, Any?>
        val noise = ((inf?.get("noise_scale") as? Number) ?: 0.667).toFloat()
        val noiseW = ((inf?.get("noise_w") as? Number) ?: 0.8).toFloat()
        val length = ((inf?.get("length_scale") as? Number) ?: 1.0).toFloat()
        val lang = ((j["language"] as? Map<String, Any?>)?.get("name_english") as? String) ?: "English"
        outDir.mkdirs()
        val tok = File(outDir, "tokens.txt")
        val sb = StringBuilder()
        for ((sym, ids) in idMap) {
            for (id in ids as List<Any?>) sb.append(sym).append(' ').append((id as Number).toInt()).append('\n')
        }
        tok.writeText(sb.toString(), Charsets.UTF_8)
        val model = File(outDir, "model.onnx")
        val meta = LinkedHashMap<String, String>()
        meta["model_type"] = "vits"
        meta["comment"] = "piper"
        meta["language"] = lang
        meta["voice"] = esp
        meta["has_espeak"] = "1"
        meta["n_speakers"] = ns.toString()
        meta["sample_rate"] = sr.toString()
        copyWithMetadata(onnx, model, meta)
        File(outDir, "ready.txt").writeText("ok\n")
        return PiperInfo(outDir, sr, ns, noise, noiseW, length)
    }

    /** The speaker order sherpa-onnx expects for Kokoro v1.0 voices. */
    val KOKORO_ORDER = listOf(
        "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
        "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
        "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
        "ef_dora", "em_alex", "ff_siwis", "hf_alpha", "hf_beta", "hm_omega", "hm_psi", "if_sara", "im_nicola",
        "jf_alpha", "jf_gongitsune", "jf_nezumi", "jf_tebukuro", "jm_kumo", "pf_dora", "pm_alex", "pm_santa",
        "zf_xiaobei", "zf_xiaoni", "zf_xiaoxiao", "zf_xiaoyi", "zm_yunjian", "zm_yunxi", "zm_yunxia", "zm_yunyang", "em_santa"
    )

    class KokoroInfo(val dir: File, val speakers: List<String>)

    /**
     * [voicesNpz] is voices-v1.0.bin (a zip of .npy files). [tokensText] is the Kokoro token table.
     * Writes model.onnx (with metadata), voices.bin and tokens.txt into [outDir].
     */
    fun prepareKokoro(onnx: File, voicesNpz: File, tokensText: String, outDir: File): KokoroInfo {
        outDir.mkdirs()
        val used = ArrayList<String>()
        val vb = File(outDir, "voices.bin")
        ZipFile(voicesNpz).use { z ->
            FileOutputStream(vb).use { fo ->
                for (name in KOKORO_ORDER) {
                    val e = z.getEntry("$name.npy") ?: continue
                    val bytes = z.getInputStream(e).use { it.readBytes() }
                    if (bytes.size < 10 || bytes[0] != 0x93.toByte() || bytes[1] != 'N'.code.toByte()) throw IllegalStateException("$name is not an .npy file.")
                    val major = bytes[6].toInt()
                    val hl = if (major == 1) ((bytes[8].toInt() and 255) or ((bytes[9].toInt() and 255) shl 8)) else
                        ((bytes[8].toInt() and 255) or ((bytes[9].toInt() and 255) shl 8) or ((bytes[10].toInt() and 255) shl 16) or ((bytes[11].toInt() and 255) shl 24))
                    val start = (if (major == 1) 10 else 12) + hl
                    val header = String(bytes, if (major == 1) 10 else 12, hl, Charsets.ISO_8859_1)
                    if (!header.contains("'<f4'") && !header.contains("\"<f4\"")) throw IllegalStateException("$name is not float32 data.")
                    if (bytes.size - start != 510 * 256 * 4) throw IllegalStateException("$name has an unexpected size.")
                    fo.write(bytes, start, bytes.size - start)
                    used.add(name)
                }
            }
        }
        if (used.isEmpty()) throw IllegalStateException("No Kokoro voices were found in " + voicesNpz.name)
        File(outDir, "tokens.txt").writeText(tokensText, Charsets.UTF_8)
        val id2 = StringBuilder()
        val s2id = StringBuilder()
        used.forEachIndexed { i, s ->
            if (i > 0) { id2.append(','); s2id.append(',') }
            id2.append(i).append("->").append(s)
            s2id.append(s).append("->").append(i)
        }
        val meta = LinkedHashMap<String, String>()
        meta["model_type"] = "kokoro"
        meta["language"] = "multi-lang, e.g., English, Chinese"
        meta["has_espeak"] = "1"
        meta["sample_rate"] = "24000"
        meta["version"] = "2"
        meta["voice"] = "en-us"
        meta["style_dim"] = "510,1,256"
        meta["n_speakers"] = used.size.toString()
        meta["id2speaker"] = id2.toString()
        meta["speaker2id"] = s2id.toString()
        meta["speaker_names"] = used.joinToString(",")
        meta["comment"] = "Kokoro v1.0 prepared by FeistTech Reading Room"
        copyWithMetadata(onnx, File(outDir, "model.onnx"), meta)
        File(outDir, "ready.txt").writeText(used.joinToString("\n") + "\n")
        return KokoroInfo(outDir, used)
    }
}
