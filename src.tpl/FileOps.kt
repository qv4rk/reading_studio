package com.feisttech.readingroom

import android.content.Context
import android.os.Environment
import android.os.StatFs
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * File operations for the Files screen: browse this app's private storage and the shared Scriptorium folder,
 * copy, move, rename, and delete through an in-app Trash. The same code is meant to go into every Scriptorium app.
 */
object FileOps {
    class Job(val id: String) {
        @Volatile var cancel = false
    }

    class Cancelled : Exception("Cancelled")

    fun shared(): File = File(Environment.getExternalStorageDirectory(), "Scriptorium")

    private fun statOf(f: File): Pair<Long, Long> {
        return try {
            var d: File? = f
            while (d != null && !d.exists()) d = d.parentFile
            val s = StatFs((d ?: f).absolutePath)
            Pair(s.availableBytes, s.totalBytes)
        } catch (e: Throwable) {
            Pair(0L, 0L)
        }
    }

    fun roots(ctx: Context): JSONArray {
        val arr = JSONArray()
        fun add(id: String, label: String, f: File?, hint: String) {
            if (f == null) return
            val (free, total) = statOf(f)
            arr.put(JSONObject().put("id", id).put("label", label).put("path", f.absolutePath).put("hint", hint).put("exists", f.exists()).put("free", free).put("total", total))
        }
        add("shared", "Scriptorium (shared)", shared(), "Every Scriptorium app can read this folder.")
        add("private", "This app's private storage", ctx.filesDir.parentFile, "Only Reading Room can see this. Move files out of here to share them.")
        add("appfiles", "App files", ctx.filesDir, "Settings and downloaded files.")
        add("ext", "App folder on the phone", ctx.getExternalFilesDir(null), "Reading Room's own folder under Android/data.")
        add("cache", "Cache", ctx.cacheDir, "Audio the app can make again. Safe to empty.")
        add("download", "Download", Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Your Downloads folder.")
        add("phone", "Phone storage", Environment.getExternalStorageDirectory(), "The top of shared storage.")
        return arr
    }

    fun list(path: String): JSONObject {
        val o = JSONObject()
        try {
            val d = File(path)
            val kids = d.listFiles()
            o.put("path", d.absolutePath)
            o.put("parent", d.parentFile?.absolutePath ?: "")
            if (kids == null) {
                o.put("error", if (!d.exists()) "This folder does not exist." else "This folder cannot be read. Allow All files access first.")
                o.put("items", JSONArray())
            } else {
                val arr = JSONArray()
                kids.sortedWith(compareBy<File>({ !it.isDirectory }, { it.name.lowercase() })).forEach { f ->
                    arr.put(
                        JSONObject().put("name", f.name).put("path", f.absolutePath).put("dir", f.isDirectory)
                            .put("size", if (f.isFile) f.length() else 0L).put("mtime", f.lastModified())
                            .put("kids", if (f.isDirectory) (f.list()?.size ?: 0) else 0)
                    )
                }
                o.put("items", arr)
            }
        } catch (t: Throwable) {
            o.put("error", t.message ?: t.toString())
            o.put("items", JSONArray())
        }
        return o
    }

    fun sizeOf(f: File, job: Job? = null): Long {
        if (f.isFile) return f.length()
        var n = 0L
        f.walkTopDown().forEach {
            if (job?.cancel == true) throw Cancelled()
            if (it.isFile) n += it.length()
        }
        return n
    }

    fun unique(dir: File, name: String): File {
        var f = File(dir, name)
        if (!f.exists()) return f
        val dot = name.lastIndexOf('.')
        val stem = if (dot > 0 && !File(dir, name).isDirectory) name.substring(0, dot) else name
        val ext = if (dot > 0 && !File(dir, name).isDirectory) name.substring(dot) else ""
        var i = 2
        while (true) {
            f = File(dir, "$stem (copy $i)$ext")
            if (!f.exists()) return f
            i++
        }
    }

    private fun inside(child: File, parent: File): Boolean {
        val c = child.canonicalPath
        val p = parent.canonicalPath
        return c == p || c.startsWith(p + File.separator)
    }

    fun isProtected(ctx: Context, f: File): Boolean {
        val c = f.canonicalPath
        val keep = listOf(
            shared(), ctx.filesDir.parentFile, ctx.filesDir, ctx.cacheDir, Environment.getExternalStorageDirectory(),
            File(shared(), "ai-models"), File(shared(), "readingroom"), File(shared(), "stacks"), File(shared(), "scribe")
        )
        return keep.any { it != null && it.canonicalPath == c }
    }

    private fun copyFile(src: File, dst: File, job: Job, tick: (Long) -> Unit) {
        dst.parentFile?.mkdirs()
        val tmp = File(dst.parentFile, dst.name + ".part")
        try {
            FileInputStream(src).use { fi ->
                FileOutputStream(tmp).use { fo ->
                    val buf = ByteArray(1 shl 20)
                    while (true) {
                        if (job.cancel) throw Cancelled()
                        val n = fi.read(buf)
                        if (n < 0) break
                        fo.write(buf, 0, n)
                        tick(n.toLong())
                    }
                }
            }
            if (tmp.length() != src.length()) throw IllegalStateException("The copy of " + src.name + " came out a different size.")
            if (dst.exists()) dst.delete()
            if (!tmp.renameTo(dst)) throw IllegalStateException("Could not finish writing " + dst.name)
            dst.setLastModified(src.lastModified())
        } catch (t: Throwable) {
            tmp.delete()
            throw t
        }
    }

    fun copyTree(src: File, dstDir: File, job: Job, tick: (Long) -> Unit): File {
        if (!src.exists()) throw IllegalStateException(src.name + " no longer exists.")
        dstDir.mkdirs()
        if (src.isDirectory && inside(dstDir, src)) throw IllegalStateException("A folder cannot be copied into itself.")
        val target = unique(dstDir, src.name)
        if (src.isFile) {
            copyFile(src, target, job, tick)
        } else {
            target.mkdirs()
            src.listFiles()?.forEach { k -> copyTree(k, target, job, tick) }
        }
        return target
    }

    fun deleteTree(f: File) {
        if (f.isDirectory) f.listFiles()?.forEach { deleteTree(it) }
        f.delete()
    }

    fun moveTree(src: File, dstDir: File, job: Job, tick: (Long) -> Unit): File {
        dstDir.mkdirs()
        if (src.isDirectory && inside(dstDir, src)) throw IllegalStateException("A folder cannot be moved into itself.")
        val target = unique(dstDir, src.name)
        if (src.renameTo(target)) {
            tick(1L)
            return target
        }
        val t = copyTree(src, dstDir, job, tick)
        // The source goes only after the copy is complete and the sizes match.
        if (sizeOf(t) != sizeOf(src)) throw IllegalStateException("The copy did not match the original, so the original was kept.")
        deleteTree(src)
        return t
    }

    fun trashRoot(ctx: Context, f: File): File {
        val inPrivate = ctx.filesDir.parentFile?.let { inside(f, it) } ?: false
        return if (inPrivate) File(ctx.filesDir, ".trash") else File(shared(), ".trash")
    }

    fun toTrash(ctx: Context, f: File, job: Job, tick: (Long) -> Unit): File {
        if (isProtected(ctx, f)) throw IllegalStateException(f.name + " is a main folder and stays in place.")
        val root = trashRoot(ctx, f)
        root.mkdirs()
        val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())
        val t = moveTree(f, root, job, tick)
        val named = File(root, stamp + "_" + f.name)
        val final = if (t.renameTo(unique(root, named.name))) File(root, unique(root, named.name).name) else t
        // Remember where it came from so it can be restored.
        File(root, final.name + ".rrmeta").writeText(f.absolutePath)
        return final
    }

    fun trashList(ctx: Context): JSONArray {
        val arr = JSONArray()
        for (root in listOf(File(shared(), ".trash"), File(ctx.filesDir, ".trash"))) {
            root.listFiles()?.filter { !it.name.endsWith(".rrmeta") }?.sortedByDescending { it.lastModified() }?.forEach { f ->
                val meta = File(root, f.name + ".rrmeta")
                arr.put(
                    JSONObject().put("name", f.name).put("path", f.absolutePath).put("dir", f.isDirectory)
                        .put("orig", if (meta.isFile) meta.readText() else "").put("mtime", f.lastModified())
                        .put("size", try { sizeOf(f) } catch (e: Throwable) { 0L })
                )
            }
        }
        return arr
    }

    fun restore(ctx: Context, f: File, job: Job, tick: (Long) -> Unit): File {
        val meta = File(f.parentFile, f.name + ".rrmeta")
        val orig = if (meta.isFile) File(meta.readText()) else null
        val dest = orig?.parentFile ?: File(shared(), "restored")
        val t = moveTree(f, dest, job, tick)
        val want = orig?.name ?: f.name
        val final = if (t.name != want && !File(dest, want).exists()) { val n = File(dest, want); t.renameTo(n); n } else t
        meta.delete()
        return final
    }

    fun rename(ctx: Context, f: File, newName: String): File {
        val n = newName.trim()
        if (n.isEmpty() || n.contains('/') || n == "." || n == "..") throw IllegalStateException("That name cannot be used.")
        if (isProtected(ctx, f)) throw IllegalStateException(f.name + " is a main folder and stays in place.")
        val t = File(f.parentFile, n)
        if (t.exists()) throw IllegalStateException("There is already something called " + n + ".")
        if (!f.renameTo(t)) throw IllegalStateException("Could not rename " + f.name + ".")
        return t
    }

    fun mkdir(parent: File, name: String): File {
        val n = name.trim()
        if (n.isEmpty() || n.contains('/') || n == "." || n == "..") throw IllegalStateException("That name cannot be used.")
        val t = File(parent, n)
        if (t.exists()) throw IllegalStateException("There is already something called " + n + ".")
        if (!t.mkdirs()) throw IllegalStateException("Could not create the folder.")
        return t
    }
}
