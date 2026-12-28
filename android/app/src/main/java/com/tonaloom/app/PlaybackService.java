package com.tonaloom.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;

/**
 * Keeps the harmony player alive in the background and exposes it to the
 * Android media controls. The actual audio engine stays in the WebView; every
 * lock-screen command is sent back to the same play/pause/seek/skip handlers.
 */
public final class PlaybackService extends Service {
    public static final String ACTION_MEDIA_COMMAND = "com.tonaloom.app.action.MEDIA_COMMAND";
    private static final String ACTION_UPDATE = "com.tonaloom.app.action.UPDATE_PLAYBACK";
    private static final String ACTION_RELEASE = "com.tonaloom.app.action.RELEASE_PLAYBACK";
    private static final String EXTRA_PLAYING = "playing";
    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_ARTIST = "artist";
    private static final String EXTRA_DURATION = "duration";
    private static final String EXTRA_POSITION = "position";
    private static final String EXTRA_PREVIOUS = "previous";
    private static final String EXTRA_NEXT = "next";
    private static final String CHANNEL_ID = "tonaloom_playback";
    private static final int NOTIFICATION_ID = 7331;

    private MediaSession mediaSession;
    private boolean inForeground;
    private boolean playing;
    private boolean hasPrevious;
    private boolean hasNext;
    private String title = "";
    private String artist = "";
    private String notificationKey = "";
    private String metadataKey = "";
    private String playbackKey = "";
    private long lastStatePositionMs = -1;
    private long durationMs;
    private long positionMs;

    public static void startOrUpdate(
            Context context,
            boolean playing,
            String title,
            String artist,
            double duration,
            double position,
            boolean hasPrevious,
            boolean hasNext) {
        Intent intent = new Intent(context, PlaybackService.class)
                .setAction(ACTION_UPDATE)
                .putExtra(EXTRA_PLAYING, playing)
                .putExtra(EXTRA_TITLE, title == null ? "" : title)
                .putExtra(EXTRA_ARTIST, artist == null ? "" : artist)
                .putExtra(EXTRA_DURATION, Math.max(0, duration))
                .putExtra(EXTRA_POSITION, Math.max(0, position))
                .putExtra(EXTRA_PREVIOUS, hasPrevious)
                .putExtra(EXTRA_NEXT, hasNext);
        try {
            if (playing) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (RuntimeException ignored) {
            // Background-start limits may reject a paused update. The running
            // service (if any) keeps its previous state; playback itself is safe.
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        mediaSession = new MediaSession(this, "Tonaloom");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { sendToPlayer("play", -1); }
            @Override public void onPause() { sendToPlayer("pause", -1); }
            @Override public void onStop() { sendToPlayer("stop", -1); }
            @Override public void onSkipToNext() { sendToPlayer("next", -1); }
            @Override public void onSkipToPrevious() { sendToPlayer("prev", -1); }
            @Override public void onSeekTo(long position) {
                sendToPlayer("seek", position / 1000.0);
            }
        });
        mediaSession.setSessionActivity(contentIntent());
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (ACTION_RELEASE.equals(action)) {
            releaseAndStop();
            return START_NOT_STICKY;
        }
        if (ACTION_UPDATE.equals(action)) {
            title = safe(intent.getStringExtra(EXTRA_TITLE));
            artist = safe(intent.getStringExtra(EXTRA_ARTIST));
            if (title.isEmpty()) {
                releaseAndStop();
                return START_NOT_STICKY;
            }
            playing = intent.getBooleanExtra(EXTRA_PLAYING, false);
            hasPrevious = intent.getBooleanExtra(EXTRA_PREVIOUS, false);
            hasNext = intent.getBooleanExtra(EXTRA_NEXT, false);
            durationMs = Math.max(0L, Math.round(intent.getDoubleExtra(EXTRA_DURATION, 0) * 1000.0));
            positionMs = Math.max(0L, Math.round(intent.getDoubleExtra(EXTRA_POSITION, 0) * 1000.0));
            if (durationMs > 0) positionMs = Math.min(positionMs, durationMs);
            updateSession();
            Notification notification = buildNotification();
            if (!inForeground) {
                startForeground(NOTIFICATION_ID, notification);
                inForeground = true;
                notificationKey = key();
            } else if (!key().equals(notificationKey)) {
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager != null) manager.notify(NOTIFICATION_ID, notification);
                notificationKey = key();
            }
            return START_NOT_STICKY;
        }

        if ("com.tonaloom.app.action.PLAY".equals(action)) sendToPlayer("play", -1);
        else if ("com.tonaloom.app.action.PAUSE".equals(action)) sendToPlayer("pause", -1);
        else if ("com.tonaloom.app.action.NEXT".equals(action)) sendToPlayer("next", -1);
        else if ("com.tonaloom.app.action.PREV".equals(action)) sendToPlayer("prev", -1);
        else if ("com.tonaloom.app.action.STOP".equals(action)) sendToPlayer("stop", -1);
        return START_NOT_STICKY;
    }

    private String key() {
        return title + "\n" + artist + "\n" + playing + "\n" + hasPrevious + "\n" + hasNext;
    }

    private static String safe(String value) {
        return value == null ? "" : value;
    }

    private void updateSession() {
        if (mediaSession == null) return;
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                | PlaybackState.ACTION_SEEK_TO;
        if (hasPrevious) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        if (hasNext) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
        String nextMetadata = title + "\n" + artist + "\n" + durationMs;
        boolean metadataChanged = !nextMetadata.equals(metadataKey);
        if (metadataChanged) {
            MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, "和声练唱");
            if (durationMs > 0) metadata.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            mediaSession.setMetadata(metadata.build());
            metadataKey = nextMetadata;
            lastStatePositionMs = -1;
        }
        String nextPlayback = playing + "\n" + actions;
        boolean stateChanged = !nextPlayback.equals(playbackKey);
        boolean movedEnough = Math.abs(positionMs - lastStatePositionMs) >= 800;
        if (metadataChanged || stateChanged || movedEnough) {
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                            positionMs, playing ? 1f : 0f)
                    .build());
            playbackKey = nextPlayback;
            lastStatePositionMs = positionMs;
        }
    }

    private Notification buildNotification() {
        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_matcha)
                .setContentTitle(title)
                .setContentText(artist)
                .setContentIntent(contentIntent())
                .setDeleteIntent(serviceIntent("com.tonaloom.app.action.STOP", 77))
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setShowWhen(false)
                .setOngoing(playing);

        if (hasPrevious) {
            builder.addAction(new Notification.Action.Builder(
                    android.graphics.drawable.Icon.createWithResource(this, R.drawable.ic_stat_previous),
                    "上一首", serviceIntent("com.tonaloom.app.action.PREV", 71)).build());
        }
        builder.addAction(new Notification.Action.Builder(
                android.graphics.drawable.Icon.createWithResource(this,
                        playing ? R.drawable.ic_stat_pause : R.drawable.ic_stat_play),
                playing ? "暂停" : "播放",
                serviceIntent(playing ? "com.tonaloom.app.action.PAUSE" : "com.tonaloom.app.action.PLAY", 72)).build());
        if (hasNext) {
            builder.addAction(new Notification.Action.Builder(
                    android.graphics.drawable.Icon.createWithResource(this, R.drawable.ic_stat_next),
                    "下一首", serviceIntent("com.tonaloom.app.action.NEXT", 73)).build());
        }
        int[] compactActions = hasPrevious && hasNext
                ? new int[]{0, 1, 2}
                : ((hasPrevious || hasNext) ? new int[]{0, 1} : new int[]{0});
        Notification.MediaStyle style = new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(compactActions);
        builder.setStyle(style);
        return builder.build();
    }

    private PendingIntent contentIntent() {
        Intent launch = new Intent(this, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, 70, launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent serviceIntent(String action, int requestCode) {
        Intent intent = new Intent(this, PlaybackService.class).setAction(action);
        return PendingIntent.getService(this, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void sendToPlayer(String command, double position) {
        Intent intent = new Intent(ACTION_MEDIA_COMMAND)
                .setPackage(getPackageName())
                .putExtra("command", command)
                .putExtra("position", position);
        sendBroadcast(intent);
    }

    private void releaseAndStop() {
        stopForeground(STOP_FOREGROUND_REMOVE);
        inForeground = false;
        if (mediaSession != null) {
            mediaSession.setActive(false);
        }
        stopSelf();
    }

    private void createChannel() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "和声练唱播放", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("显示正在播放的歌曲和播放控制");
        channel.setShowBadge(false);
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.setCallback(null);
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
