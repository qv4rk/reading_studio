package com.feisttech.readingroom

import android.app.ActivityManager
import android.content.Context
import android.os.Debug
import org.json.JSONObject
import java.io.File

/** Reads how much memory the phone and this app have, so big models are only loaded when they fit. */
object Mem {
    fun snapshot(ctx: Context): JSONObject {
        val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mi)
        val dbg = Debug.MemoryInfo()
        Debug.getMemoryInfo(dbg)
        val rt = Runtime.getRuntime()
        val o = JSONObject()
        o.put("totalMb", mi.totalMem / 1048576L)
        o.put("availMb", mi.availMem / 1048576L)
        o.put("thresholdMb", mi.threshold / 1048576L)
        o.put("low", mi.lowMemory)
        o.put("appPssMb", dbg.totalPss / 1024L)
        o.put("appNativeMb", Debug.getNativeHeapAllocatedSize() / 1048576L)
        o.put("appJavaMb", (rt.totalMemory() - rt.freeMemory()) / 1048576L)
        o.put("javaMaxMb", rt.maxMemory() / 1048576L)
        o.put("memoryClass", am.memoryClass)
        o.put("largeMemoryClass", am.largeMemoryClass)
        o.put("llmLoaded", Engine.loadedName)
        o.put("voicesLoadedMb", LocalTts.loadedMb())
        return o
    }

    fun availMb(ctx: Context): Long {
        val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mi)
        return mi.availMem / 1048576L
    }

    fun sizeMb(f: File): Long {
        var b = 0L
        if (f.isFile) b = f.length() else f.walkTopDown().forEach { if (it.isFile) b += it.length() }
        return b / 1048576L
    }

    /** Memory a language model needs while it runs: the files, plus room for the context and the runtime. */
    fun needMb(modelFiles: File?, fallbackMb: Long): Long {
        val m = if (modelFiles != null && modelFiles.exists()) sizeMb(modelFiles) else fallbackMb
        return (m * 1.15).toLong() + 500L
    }
}
