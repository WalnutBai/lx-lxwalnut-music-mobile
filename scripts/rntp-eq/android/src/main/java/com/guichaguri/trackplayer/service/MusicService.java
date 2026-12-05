package com.guichaguri.trackplayer.service;

import android.content.Context;
import android.content.Intent;
import android.media.browse.MediaBrowser.MediaItem;
import android.media.session.MediaSession;
import android.net.Uri;
import android.service.media.MediaBrowserService;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.view.KeyEvent;
import android.util.Log;

import java.util.ArrayDeque;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import androidx.core.app.NotificationCompat;
import androidx.localbroadcastmanager.content.LocalBroadcastManager;
import androidx.media.MediaSessionManager;
import androidx.media.session.MediaButtonReceiver;
import androidx.media3.common.util.UnstableApi;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableArray;
import com.guichaguri.trackplayer.R;

import javax.annotation.Nullable;

/**
 * @author Guichaguri
 */
@UnstableApi
public class MusicService extends MediaBrowserService {

    public static final String CONTROL_INTENT = "com.guichaguri.trackplayer.control";
    public static final String CONTROL_EVENT = "track-player-control";
    public static final String COMMAND_EXTRA = "command";
    // Exported only for the browser protocol. Internal intents are distinguished by filter data,
    // not extras (Android uses the intent filter to cache a service's binding).
    private static final Uri INTERNAL_ROUTE = Uri.parse("lx-playback://internal/" + UUID.randomUUID());

    public static Intent internalIntent(Context context) {
        return new Intent(context, MusicService.class).setData(INTERNAL_ROUTE);
    }
    public static final String VIVO_BROWSER_PACKAGE = "com.vivo.musicwidgetmix";
    private static final String START_SESSION_PLAYBACK = "com.guichaguri.trackplayer.sessionPlay";
    private final ArrayDeque<String> pendingCommands = new ArrayDeque<>();
    private boolean sessionStartRequested;
    private boolean started;
    private boolean controlStartup;
    private boolean destroying;
    private static boolean running;
    private static Runnable playbackStoppedListener;

    public static void setPlaybackStoppedListener(Runnable listener) {
        playbackStoppedListener = listener;
    }

    public static boolean isRunning() {
        return running;
    }

    MusicManager manager;
    Handler handler;

    public void emit(String event, Bundle data) {
        Intent intent = new Intent(Utils.EVENT_INTENT);

        intent.putExtra("event", event);
        if(data != null) intent.putExtra("data", data);

        LocalBroadcastManager.getInstance(this).sendBroadcast(intent);
    }

    private void ensureManager() {
        if (manager != null) return;
        handler = new Handler(getMainLooper());
        manager = new MusicManager(this);
    }

    public void destroy() {
        pendingCommands.clear();
        sessionStartRequested = false;
        controlStartup = false;
        started = false;
        boolean wasRunning = running;
        running = false;
        if (wasRunning && playbackStoppedListener != null) playbackStoppedListener.run();

        stopService(new Intent(this, TrackPlayerHeadlessService.class));
        if (handler != null) handler.removeCallbacksAndMessages(null);
        if (manager == null) return;

        if (getSessionToken() != null && !destroying) {
            // MediaBrowserService cannot replace its token while clients are connected.
            manager.resetForBrowser();
        } else {
            manager.destroy();
            manager = null;
            handler = null;
        }
    }

    private boolean isColdSessionCaller() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false;
        MediaSessionManager.RemoteUserInfo caller = manager.getMetadata().getSession().getCurrentControllerInfo();
        if (VIVO_BROWSER_PACKAGE.equals(caller.getPackageName())) return true;
        String pkg = caller.getPackageName();
        return ("com.android.systemui".equals(pkg) || "com.vivo.systemuiplugin".equals(pkg))
                && MediaSessionManager.getSessionManager(this).isTrustedForMediaControl(caller);
    }

    // Returns false only when the normal JS media-session listener owns this command.
    public boolean handleSessionCommand(String command) {
        if (started && !controlStartup) return false;
        if (!started) {
            if (getSessionToken() == null || !isColdSessionCaller()) return true;
            if (!sessionStartRequested) {
                if (!"play".equals(command)) return true;
                Intent start = internalIntent(this).setAction(START_SESSION_PLAYBACK);
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(start);
                    else startService(start);
                    sessionStartRequested = true;
                } catch (IllegalStateException | SecurityException error) {
                    Log.w(Utils.LOG, "media session playback start rejected", error);
                    return true;
                }
            }
        }
        pendingCommands.add(command);
        if (started) emit(CONTROL_EVENT, null);
        return true;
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
            // A browser binding can keep the service alive after stopSelf().
            if (getSessionToken() != null) destroy();
            stopForeground(true);
            stopSelf();
        }
        return !keepService;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        String action = intent.getAction();
        if (Utils.CONNECT_INTENT.equals(action) && INTERNAL_ROUTE.equals(intent.getData())) {
            return manager == null ? null : new MusicBinder(this, manager);
        }
        return SERVICE_INTERFACE.equals(action) ? super.onBind(intent) : null;
    }

    @Override
    public BrowserRoot onGetRoot(String clientPackageName, int clientUid, Bundle rootHints) {
        if (!VIVO_BROWSER_PACKAGE.equals(clientPackageName)) return null;
        if (getSessionToken() == null) {
            ensureManager();
            if (!started) manager.getMetadata().prepareBrowserSession();
            setSessionToken((MediaSession.Token) manager.getMetadata().getSession().getSessionToken().getToken());
        }
        return new BrowserRoot(getPackageName(), null);
    }

    @Override
    public void onLoadChildren(String parentId, Result<List<MediaItem>> result) {
        result.sendResult(Collections.emptyList());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        boolean media = Intent.ACTION_MEDIA_BUTTON.equals(action);
        if (!media && (intent == null || !INTERNAL_ROUTE.equals(intent.getData()))) {
            if (!started) stopSelf(startId);
            return START_NOT_STICKY;
        }
        boolean widget = CONTROL_INTENT.equals(action);
        boolean session = START_SESSION_PLAYBACK.equals(action);
        if (!started) showStartupNotification();
        if (session) sessionStartRequested = false;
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
        }

        if (!started) {
            controlStartup = media || widget || session;
            ensureManager();
            started = true;
            running = true;
            startService(new Intent(this, TrackPlayerHeadlessService.class)
                    .putExtra(TrackPlayerHeadlessService.EXTERNAL_CONTROL, controlStartup));
        } else if (!media && !widget && !session) {
            // A foreground initialization joining a cold start now owns the service.
            controlStartup = false;
        } else {
            emit(CONTROL_EVENT, null);
        }
        return START_NOT_STICKY;
    }

    private void showStartupNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            String channel = Utils.getNotificationChannel(this);
            startForeground(1, new NotificationCompat.Builder(this, channel)
                    .setSmallIcon(R.drawable.play)
                    .setContentTitle(getApplicationInfo().loadLabel(getPackageManager()))
                    .setOnlyAlertOnce(true)
                    .setSilent(true)
                    .build());
        }
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        destroying = true;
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
            stopForeground(true);
            stopSelf();
        }
    }
}
