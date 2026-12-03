package com.guichaguri.trackplayer.service;

import android.content.Intent;
import android.media.session.MediaSession;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.view.KeyEvent;
import android.util.Log;

import java.util.ArrayDeque;

import androidx.core.app.NotificationCompat;
import androidx.localbroadcastmanager.content.LocalBroadcastManager;
import androidx.media.session.MediaButtonReceiver;
import androidx.media3.common.util.UnstableApi;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.guichaguri.trackplayer.R;
import com.facebook.react.jstasks.HeadlessJsTaskConfig;

import javax.annotation.Nullable;

/**
 * @author Guichaguri
 */
@UnstableApi
public class MusicService extends HeadlessJsTaskService {

    public static final String CONTROL_INTENT = "com.guichaguri.trackplayer.control";
    public static final String CONTROL_EVENT = "track-player-control";
    public static final String COMMAND_EXTRA = "command";
    public static final String SESSION_CHANGED = "com.guichaguri.trackplayer.sessionChanged";
    private static MediaSession.Token platformSessionToken;

    public static MediaSession.Token getPlatformSessionToken() {
        return platformSessionToken;
    }

    private void publishSessionToken(MediaSession.Token token) {
        platformSessionToken = token;
        LocalBroadcastManager.getInstance(this).sendBroadcast(new Intent(SESSION_CHANGED));
    }
    private final ArrayDeque<String> pendingCommands = new ArrayDeque<>();
    private boolean started;
    private boolean controlStartup;
    private static boolean running;

    public static boolean isRunning() {
        return running;
    }

    MusicManager manager;
    Handler handler;

    @Nullable
    @Override
    protected HeadlessJsTaskConfig getTaskConfig(Intent intent) {
        WritableMap data = Arguments.createMap();
        data.putBoolean("externalControl", controlStartup);
        return new HeadlessJsTaskConfig("TrackPlayer", data, 0, true);
    }

    @Override
    public void onHeadlessJsTaskFinish(int taskId) {
        // Overridden to prevent the service from being terminated
    }

    public void emit(String event, Bundle data) {
        Intent intent = new Intent(Utils.EVENT_INTENT);

        intent.putExtra("event", event);
        if(data != null) intent.putExtra("data", data);

        LocalBroadcastManager.getInstance(this).sendBroadcast(intent);
    }

    public void destroy() {
        pendingCommands.clear();
        started = false;
        if(handler != null) {
            handler.removeCallbacksAndMessages(null);
            handler = null;
        }

        if(manager != null) {
            publishSessionToken(null);
            manager.destroy();
            manager = null;
        }
    }

    private String mediaCommand(KeyEvent key) {
        switch (key.getKeyCode()) {
            case KeyEvent.KEYCODE_MEDIA_PLAY: return "play";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK: return "toggle";
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return "pause";
            case KeyEvent.KEYCODE_MEDIA_STOP: return "stop";
            case KeyEvent.KEYCODE_MEDIA_NEXT: return "next";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: return "previous";
            default: return null;
        }
    }

    public WritableArray takePendingCommands() {
        WritableArray commands = Arguments.createArray();
        while (!pendingCommands.isEmpty()) commands.pushString(pendingCommands.remove());
        return commands;
    }

    public boolean finishControlStartup(boolean keepService) {
        if (!controlStartup || !pendingCommands.isEmpty()) return false;
        controlStartup = false;
        if (!keepService) {
            stopForeground(true);
            stopSelf();
        }
        return !keepService;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        if(Utils.CONNECT_INTENT.equals(intent.getAction())) {
            return manager == null ? null : new MusicBinder(this, manager);
        }

        return super.onBind(intent);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        boolean media = Intent.ACTION_MEDIA_BUTTON.equals(action);
        boolean widget = CONTROL_INTENT.equals(action);
        String command = null;
        if (media) {
            KeyEvent key = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
            if (key == null || key.getAction() != KeyEvent.ACTION_DOWN || key.getRepeatCount() != 0) {
                if (!started) stopSelf(startId);
                return START_NOT_STICKY;
            }
            if (started && !controlStartup && manager.getMetadata().getSession().isActive()) {
                // The live session owns this intent. Never replay it through the queue.
                MediaButtonReceiver.handleIntent(manager.getMetadata().getSession(), intent);
                return START_NOT_STICKY;
            }
            command = mediaCommand(key);
        } else if (widget) {
            command = intent.getStringExtra(COMMAND_EXTRA);
        }
        if (media || widget) {
            if (command == null || (!started && ("pause".equals(command) || "stop".equals(command)))) {
                if (!started) stopSelf(startId);
                return START_NOT_STICKY;
            }
            pendingCommands.add(command);
            Log.d(Utils.LOG, "playback control source=" + (widget ? "widget" : "media") + " command=" + command);
        }

        if (!started) {
            controlStartup = media || widget;
            handler = new Handler(getMainLooper());
            manager = new MusicManager(this);
            publishSessionToken((MediaSession.Token) manager.getMetadata().getSession().getSessionToken().getToken());
            started = true;
            if (controlStartup) Log.d(Utils.LOG, "cold playback starting TrackPlayer headless task");
            super.onStartCommand(intent, flags, startId);
        } else if (!media && !widget) {
            // A foreground initialization joining a cold start now owns the service.
            controlStartup = false;
        } else {
            emit(CONTROL_EVENT, null);
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            String channel = Utils.getNotificationChannel(this);
            startForeground(1, new NotificationCompat.Builder(this, channel)
                    .setSmallIcon(R.drawable.play)
                    .setContentTitle(getApplicationInfo().loadLabel(getPackageManager()))
                    .setOnlyAlertOnce(true)
                    .setSilent(true)
                    .build());
        }
        running = true;
    }

    @Override
    public void onDestroy() {
        running = false;
        super.onDestroy();

        destroy();
        stopForeground(true);
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);

        if (manager == null || manager.shouldStopWithApp()) {
            if (manager != null && manager.getPlayback() != null) {
                manager.getPlayback().stop();
            }
            destroy();
            stopSelf();
        }
    }
}
