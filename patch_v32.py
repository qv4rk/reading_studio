#!/usr/bin/env python3
"""Upgrades Reading Room Studio from v3.1.1 to v3.2.0."""
import re
from pathlib import Path

ROOT = Path(".")

# 1. Remove old bare KeepAliveService from Engine.kt (moves to MediaKeepAlive.kt)
eng_p = ROOT / "src.tpl" / "Engine.kt"
eng = eng_p.read_text(encoding="utf-8")
eng = re.sub(r"/\*\* Keeps reading and model work alive[\s\S]*$", "", eng).rstrip() + "\n"
eng_p.write_text(eng, encoding="utf-8")

# 2. Create MediaKeepAlive.kt (AudioFocusRequest + MediaSession + MediaStyle mini-player)
(ROOT / "src.tpl" / "MediaKeepAlive.kt").write_text("""package com.feisttech.readingroom

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder

/** Event bus bridging AudioFocus, MediaSession, and notification buttons back to MainActivity/WebView. */
object MediaBus {
    @Volatile var onAction: ((String) -> Unit)? = null
}

/** Handles Android AudioFocus so phone calls and other media apps cleanly pause Reading Room. */
object AudioFocusHelper {
    private var am: AudioManager? = null
    private var req: AudioFocusRequest? = null
    @Volatile private var pausedByFocus = false

    private val listener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS -> {
                pausedByFocus = false
                MediaBus.onAction?.invoke("pause")
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT,
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                pausedByFocus = true
                MediaBus.onAction?.invoke("pause")
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                if (pausedByFocus) {
                    pausedByFocus = false
                    MediaBus.onAction?.invoke("resume")
                }
            }
        }
    }

    fun request(ctx: Context): Boolean {
        val mgr = (am ?: (ctx.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager).also { am = it })
        if (req == null) {
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs)
                .setWillPauseWhenDucked(true)
                .setAcceptsDelayedFocusGain(true)
                .setOnAudioFocusChangeListener(listener)
                .build()
        }
        return mgr.requestAudioFocus(req!!) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    fun abandon() {
        pausedByFocus = false
        try { req?.let { am?.abandonAudioFocusRequest(it) } } catch (_: Throwable) {}
    }
}

/** Foreground service with Notification.MediaStyle mini-player (Prev / Play-Pause / Next) & MediaSession. */
class KeepAliveService : Service() {
    companion object {
        const val CH_ID = "readingroom_media"
        const val ACT_PREV = "com.feisttech.readingroom.MEDIA_PREV"
        const val ACT_TOGGLE = "com.feisttech.readingroom.MEDIA_TOGGLE"
        const val ACT_NEXT = "com.feisttech.readingroom.MEDIA_NEXT"
        const val ACT_UPDATE = "com.feisttech.readingroom.MEDIA_UPDATE"
    }

    private var session: MediaSession? = null
    private var curTitle = "Reading Room"
    private var curSpeaker = "Ready"
    private var curPlaying = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel(CH_ID, "Reading Room Player", NotificationManager.IMPORTANCE_LOW))
        session = MediaSession(this, "ReadingRoomSession").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() { MediaBus.onAction?.invoke("resume") }
                override fun onPause() { MediaBus.onAction?.invoke("pause") }
                override fun onSkipToNext() { MediaBus.onAction?.invoke("next") }
                override fun onSkipToPrevious() { MediaBus.onAction?.invoke("prev") }
                override fun onStop() { MediaBus.onAction?.invoke("pause") }
            })
            isActive = true
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACT_PREV -> { MediaBus.onAction?.invoke("prev"); return START_NOT_STICKY }
            ACT_TOGGLE -> { MediaBus.onAction?.invoke("toggle"); return START_NOT_STICKY }
            ACT_NEXT -> { MediaBus.onAction?.invoke("next"); return START_NOT_STICKY }
            ACT_UPDATE -> {
                curTitle = intent.getStringExtra("title") ?: curTitle
                curSpeaker = intent.getStringExtra("speaker") ?: curSpeaker
                curPlaying = intent.getBooleanExtra("playing", curPlaying)
            }
        }
        val n = buildNotification()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK or ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(2, n)
        }
        return START_NOT_STICKY
    }

    private fun pi(action: String, code: Int): PendingIntent {
        val i = Intent(this, KeepAliveService::class.java).setAction(action)
        return PendingIntent.getService(this, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun buildNotification(): Notification {
        val st = if (curPlaying) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
        val actions = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS
        session?.setPlaybackState(PlaybackState.Builder().setActions(actions).setState(st, 0L, 1f).build())
        session?.setMetadata(
            MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, curTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, curSpeaker)
                .build()
        )
        val openApp = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val prevAct = Notification.Action.Builder(
            Icon.createWithResource(this, android.R.drawable.ic_media_previous), "Prev", pi(ACT_PREV, 11)
        ).build()
        val toggleAct = Notification.Action.Builder(
            Icon.createWithResource(this, if (curPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play),
            if (curPlaying) "Pause" else "Play", pi(ACT_TOGGLE, 12)
        ).build()
        val nextAct = Notification.Action.Builder(
            Icon.createWithResource(this, android.R.drawable.ic_media_next), "Next", pi(ACT_NEXT, 13)
        ).build()

        return Notification.Builder(this, CH_ID)
            .setContentTitle(curTitle)
            .setContentText(curSpeaker)
            .setSmallIcon(android.R.drawable.stat_sys_headset)
            .setContentIntent(openApp)
            .setOngoing(curPlaying)
            .addAction(prevAct)
            .addAction(toggleAct)
            .addAction(nextAct)
            .setStyle(Notification.MediaStyle().setMediaSession(session?.sessionToken).setShowActionsInCompactView(0, 1, 2))
            .build()
    }

    override fun onDestroy() {
        try { session?.isActive = false; session?.release() } catch (_: Throwable) {}
        session = null
        super.onDestroy()
    }
}
""", encoding="utf-8")

# 3. Patch AudioHub.kt to request/abandon AudioFocus around playback
ah_p = ROOT / "src.tpl" / "AudioHub.kt"
ah = ah_p.read_text(encoding="utf-8")
if "AudioFocusHelper.request" not in ah:
    ah = ah.replace(
        "current = id\n",
        "current = id\n        AudioFocusHelper.request(ctx)\n",
        1
    )
    ah = ah.replace(
        "fun stop() {\n        current = \"\"",
        "fun stop() {\n        current = \"\"\n        AudioFocusHelper.abandon()",
        1
    )
    ah_p.write_text(ah, encoding="utf-8")

# 4. Patch MainActivity.kt to wire MediaBus + Native.updateMediaState()
ma_p = ROOT / "src.tpl" / "MainActivity.kt"
ma = ma_p.read_text(encoding="utf-8")
if "MediaBus.onAction" not in ma:
    ma = ma.replace(
        "stt = SpeechInputBridge(this) { json -> emit(json) }",
        'stt = SpeechInputBridge(this) { json -> emit(json) }\n        MediaBus.onAction = { act -> emit(JSONObject().put("type", "media").put("action", act).toString()) }'
    )
    ma = ma.replace(
        "try { stt.destroy() } catch (e: Throwable) { }",
        "MediaBus.onAction = null\n        AudioFocusHelper.abandon()\n        try { stt.destroy() } catch (e: Throwable) { }"
    )
    ma = ma.replace(
        "@JavascriptInterface fun openAccessibilitySettings()",
        """@JavascriptInterface fun updateMediaState(title: String, speaker: String, playing: Boolean) {
            runOnUiThread {
                try {
                    val i = Intent(this@MainActivity, KeepAliveService::class.java)
                        .setAction(KeepAliveService.ACT_UPDATE)
                        .putExtra("title", title)
                        .putExtra("speaker", speaker)
                        .putExtra("playing", playing)
                    startForegroundService(i)
                } catch (_: Throwable) {}
            }
        }
        @JavascriptInterface fun openAccessibilitySettings()"""
    )
    ma_p.write_text(ma, encoding="utf-8")

# 5. Patch speech.js: wire live A-B Repeat loop in advance() + MediaSession/AudioFocus events
sp_p = ROOT / "assets" / "js" / "speech.js"
sp = sp_p.read_text(encoding="utf-8")
if "RR.AB && RR.AB.on" not in sp:
    sp = sp.replace(
        "function advance() {\n    stopTimers(); Player.i++;",
        """function advance() {
    stopTimers();
    if (RR.AB && RR.AB.on && RR.AB.a != null && RR.AB.b != null && RR.AB.b >= RR.AB.a && Player.i >= RR.AB.b) {
      Player.i = RR.AB.a; RR.S.story.pos = Player.i; Player.tk++; speakCurrent(); return;
    }
    Player.i++;"""
    )
    sp_p.write_text(sp, encoding="utf-8")

# 6. Patch read.js: Follow-Play scroll lock + automatic Markdown AI logging + MediaStyle sync
rd_p = ROOT / "assets" / "js" / "read.js"
rd = rd_p.read_text(encoding="utf-8")
if "RR.followPlay" not in rd:
    rd = rd.replace(
        "if (scroll) {",
        "if (scroll && RR.followPlay !== false) {"
    )
if "updateMediaState" not in rd:
    rd = rd.replace(
        "$('#dock-voice').textContent = v.name + ' · ' + v.label;",
        "$('#dock-voice').textContent = v.name + ' · ' + v.label;\n    if (NAT && NAT.updateMediaState) { try { NAT.updateMediaState(title, v.name + ' · ' + v.label, !!Pl.playing); } catch (_) {} }"
    )
if "RR.logAiMarkdown" not in rd:
    rd = rd.replace(
        "try { out = await transport([{ role: 'system', content: sys }, { role: 'user', content: body }], inst ? 6 : 14); }",
        "try { out = await transport([{ role: 'system', content: sys }, { role: 'user', content: body }], inst ? 6 : 14); if (RR.logAiMarkdown) RR.logAiMarkdown('Quote #' + (q.id + 1), body, out); }"
    )
rd_p.write_text(rd, encoding="utf-8")

# 7. Patch text.js: fix UTF-8 normKey() regex
tx_p = ROOT / "assets" / "js" / "text.js"
tx = tx_p.read_text(encoding="utf-8")
tx = re.sub(r"function normKey\(s\)\s*\{[^}]+\}", r"function normKey(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9\\u00C0-\\u024F]+/g, ' ').trim().slice(0, 60); }", tx)
tx_p.write_text(tx, encoding="utf-8")

# 8. Upgrade v31-addons.js with 6-Skin Suite Theme Engine, Follow-Play toggle, MediaBus listener, and AI Markdown Log viewer
v32_tail = """
  // --- 4. v3.2: MediaSession / AudioFocus event handler ---
  RR.onNative && RR.onNative(m => {
    if (m.type !== 'media' || !RR.Player) return;
    if (m.action === 'pause' && RR.Player.playing) RR.Player.pause();
    else if (m.action === 'resume' && !RR.Player.playing) RR.Player.playFrom(RR.Player.i);
    else if (m.action === 'toggle') RR.Player.toggle();
    else if (m.action === 'next') RR.Player.step(1);
    else if (m.action === 'prev') RR.Player.step(-1);
  });

  // --- 5. v3.2: Follow-Play lock + Markdown AI Log viewer ---
  RR.followPlay = true;
  const abBtns = $('#ab-bar .btns');
  if (abBtns && !$('#follow-btn')) {
    abBtns.insertAdjacentHTML('beforeend',
      '<button class="btn sm gold" id="follow-btn">Follow: ON</button><button class="btn sm" id="ailog-btn">AI Log</button>');
    $('#follow-btn').onclick = () => {
      RR.followPlay = !RR.followPlay;
      $('#follow-btn').textContent = 'Follow: ' + (RR.followPlay ? 'ON' : 'Off');
      $('#follow-btn').classList.toggle('gold', RR.followPlay);
    };
    $('#ailog-btn').onclick = () => {
      const name = ((RR.S.story.title || 'story').replace(/[^\\w-]+/g, '_').slice(0, 32) || 'story') + '_ai_log.md';
      const path = '/storage/emulated/0/Scriptorium/readingroom/logs/' + name;
      const raw = NAT ? String(NAT.readTextFile(path) || '') : '';
      const txt = (!raw || raw.indexOf('ERR:') === 0) ? 'No AI tagging log recorded for this book yet.' : raw;
      RR.sheet('<h3>AI Interaction Log (' + esc(name) + ')</h3><pre class="out" style="max-height:58dvh">' + esc(txt) + '</pre><div class="btns" style="margin-top:.75rem"><button class="btn gold grow" onclick="window.RR.closeSheet()">Close</button></div>');
    };
  }

  RR.logAiMarkdown = function (label, promptText, rawReply) {
    if (!NAT || !NAT.hasAllFiles || !NAT.hasAllFiles()) return;
    const name = ((RR.S.story.title || 'story').replace(/[^\\w-]+/g, '_').slice(0, 32) || 'story') + '_ai_log.md';
    const path = '/storage/emulated/0/Scriptorium/readingroom/logs/' + name;
    const prev = String(NAT.readTextFile(path) || '');
    const base = prev.indexOf('ERR:') === 0 ? ('# AI Interaction Log — ' + (RR.S.story.title || 'Untitled') + '\\n') : prev;
    const entry = '\\n## ' + label + ' · ' + new Date().toISOString() + '\\n**Prompt:**\\n```text\\n' + String(promptText || '') + '\\n```\\n**Raw Output:**\\n```text\\n' + String(rawReply || '') + '\\n```\\n';
    try { NAT.writeShared('readingroom/logs/' + name, base + entry); } catch (_) {}
  };

  // --- 6. v3.2: Unified 6-Skin Scriptorium Suite Engine ---
  const SKINS = {
    night:    ['#10131a','#0b0e15','#191c23','#1d2027','#272a31','#e0e2ec','#99907c','#f2ca50','#44e2cd'],
    day:      ['#f9f9fb','#e8eaef','#ffffff','#f0f1f5','#e2e4ec','#191c20','#74777f','#b88700','#008375'],
    princess: ['#1b101a','#120911','#281827','#301c2f','#362135','#fbf2f8','#c49bb3','#f5b8d0','#d8b4fe'],
    warrior:  ['#121110','#0a0908','#1d1b19','#24211e','#2a2623','#f2ece6','#9e9185','#e85d4a','#d4a359'],
    google:   ['#f8f9fa','#e8eaed','#ffffff','#f1f3f4','#e8f0fe','#202124','#5f6368','#1a73e8','#1e8e3e'],
    solar:    ['#070b14','#04070d','#0f1626','#141d31','#182238','#e6f0ff','#8ba3c7','#f4c542','#38bdf8']
  };
  function applySkin(name) {
    const p = SKINS[name] || SKINS.night;
    const r = document.documentElement.style;
    ['--surface','--c-lowest','--c-low','--c','--c-high','--on','--on-var','--primary','--secondary'].forEach((v, i) => r.setProperty(v, p[i]));
    RR.S.set.skin = name; RR.save && RR.save();
  }
  const hdr = $('.hdr-r');
  if (hdr && !$('#skin-btn')) {
    hdr.insertAdjacentHTML('afterbegin', '<button class="chip" id="skin-btn" title="Suite Skin">Skin</button>');
    $('#skin-btn').onclick = () => {
      const order = Object.keys(SKINS);
      const cur = RR.S.set.skin || 'night';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      applySkin(next);
      toast('Skin: ' + next.charAt(0).toUpperCase() + next.slice(1));
    };
  }
  if (RR.S && RR.S.set && RR.S.set.skin) applySkin(RR.S.set.skin);
"""

v31_p = ROOT / "assets" / "js" / "v31-addons.js"
v31 = v31_p.read_text(encoding="utf-8")
if "v3.2: Unified 6-Skin" not in v31:
    v31 = v31.replace("  drawBms();\n})(window.RR);", "  drawBms();\n" + v32_tail + "\n})(window.RR);")
    v31_p.write_text(v31, encoding="utf-8")

# 9. Bump version to 3.2.0 in GitHub Actions workflow & appInfo
wf_p = ROOT / ".github" / "workflows" / "build-apk.yml"
wf = wf_p.read_text(encoding="utf-8")
wf = wf.replace('VER: "3.1.1"', 'VER: "3.2.0"').replace('VCODE: "311"', 'VCODE: "320"')
wf = wf.replace('FeistTech-Reading-Room-v3.1.1', 'FeistTech-Reading-Room-v3.2.0')
wf_p.write_text(wf, encoding="utf-8")

ma = ma_p.read_text(encoding="utf-8").replace('put("version", "3.0.0")', 'put("version", "3.2.0")')
ma_p.write_text(ma, encoding="utf-8")

print("Patched v3.2.0 cleanly.")
