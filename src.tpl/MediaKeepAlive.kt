package com.feisttech.readingroom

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
