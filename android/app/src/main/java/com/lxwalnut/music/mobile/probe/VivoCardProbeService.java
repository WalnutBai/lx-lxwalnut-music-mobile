package com.lxwalnut.music.mobile.probe;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.browse.MediaBrowser.MediaItem;
import android.media.session.MediaSessionManager;
import android.media.session.MediaSessionManager.RemoteUserInfo;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Handler;

import androidx.localbroadcastmanager.content.LocalBroadcastManager;
import android.service.media.MediaBrowserService;
import android.util.Log;

import com.guichaguri.trackplayer.service.MusicService;

import java.util.Collections;
import java.util.List;

public final class VivoCardProbeService extends MediaBrowserService {
    private static final String TAG = "LxVivoCardProbe";
    private static final String CARD = "com.vivo.musicwidgetmix";
    private static final String CARD_ACTION = CARD + ".support.service";
    private static final long TRACK_ACTIONS = PlaybackState.ACTION_SEEK_TO
            | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS;
    private MediaSession probeSession;
    private MediaController playbackController;
    private final MediaController.Callback playbackUpdates = new MediaController.Callback() {
        @Override
        public void onMetadataChanged(MediaMetadata metadata) {
            probeSession.setMetadata(metadata);
        }

        @Override
        public void onPlaybackStateChanged(PlaybackState state) {
            publishState(state);
        }
    };
    private final BroadcastReceiver sessionChanged = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            attachPlaybackSession();
        }
    };

    private void attachPlaybackSession() {
        if (playbackController != null) playbackController.unregisterCallback(playbackUpdates);
        MediaSession.Token token = MusicService.getPlatformSessionToken();
        playbackController = token == null ? null : new MediaController(this, token);
        if (playbackController != null) {
            playbackController.registerCallback(playbackUpdates, new Handler(getMainLooper()));
            probeSession.setMetadata(playbackController.getMetadata());
            publishState(playbackController.getPlaybackState());
        } else {
            probeSession.setMetadata(null);
            publishState(null);
        }
    }

    private void publishState(PlaybackState state) {
        // The placeholder can seek only after the real player is attached and seekable.
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE;
        if (playbackController != null && state != null) actions |= state.getActions() & TRACK_ACTIONS;
        PlaybackState.Builder cardState = new PlaybackState.Builder().setActions(actions);
        if (state == null) {
            cardState.setState(PlaybackState.STATE_PAUSED, 0, 0);
        } else {
            cardState.setState(state.getState(), state.getPosition(),
                    state.getPlaybackSpeed(), state.getLastPositionUpdateTime());
            cardState.setBufferedPosition(state.getBufferedPosition());
        }
        probeSession.setPlaybackState(cardState.build());
    }

    private MediaController.TransportControls trackControls(long action) {
        if (playbackController == null || !isReadyCaller()) return null;
        PlaybackState state = playbackController.getPlaybackState();
        return state != null && (state.getActions() & action) != 0
                ? playbackController.getTransportControls()
                : null;
    }

    private boolean isReadyCaller() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false;
        RemoteUserInfo caller = probeSession.getCurrentControllerInfo();
        String pkg = caller.getPackageName();
        if (CARD.equals(pkg)) return true;
        // System controls can target this session on OriginOS even if it is inactive.
        return ("com.android.systemui".equals(pkg) || "com.vivo.systemuiplugin".equals(pkg))
                && getSystemService(MediaSessionManager.class).isTrustedForMediaControl(caller);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        Log.i(TAG, "service_created");
        MediaSession.Token liveToken = MusicService.getPlatformSessionToken();
        if (liveToken != null && new MediaController(this, liveToken).getMetadata() != null) {
            // OriginOS may select a connected browser session even when it is inactive.
            // Reuse the real token in this case instead of shadowing its metadata and actions.
            setSessionToken(liveToken);
            Log.i(TAG, "using_trackplayer_session");
            return;
        }

        // A cold browser connection stays silent until an explicit Play.
        probeSession = new MediaSession(this, TAG);
        publishState(null);
        probeSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                forwardFromCard("play");
            }

            @Override
            public void onPause() {
                forwardFromCard("pause");
            }

            @Override
            public void onSeekTo(long pos) {
                if (pos < 0) return;
                MediaController.TransportControls controls = trackControls(PlaybackState.ACTION_SEEK_TO);
                if (controls != null) controls.seekTo(pos);
            }

            @Override
            public void onSkipToNext() {
                MediaController.TransportControls controls = trackControls(PlaybackState.ACTION_SKIP_TO_NEXT);
                if (controls != null) controls.skipToNext();
            }

            @Override
            public void onSkipToPrevious() {
                MediaController.TransportControls controls = trackControls(PlaybackState.ACTION_SKIP_TO_PREVIOUS);
                if (controls != null) controls.skipToPrevious();
            }

            @Override
            public boolean onMediaButtonEvent(Intent intent) {
                // Allow the platform to map supported media keys once a real player exists.
                return playbackController == null || !isReadyCaller() || super.onMediaButtonEvent(intent);
            }
        });
        setSessionToken(probeSession.getSessionToken());
        LocalBroadcastManager.getInstance(this).registerReceiver(sessionChanged,
                new IntentFilter(MusicService.SESSION_CHANGED));
        attachPlaybackSession();
    }

    private boolean isCardCaller() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false;
        // A browser session token can be handed to another controller.
        RemoteUserInfo caller = probeSession.getCurrentControllerInfo();
        return CARD.equals(caller.getPackageName());
    }

    private void forwardFromCard(String command) {
        if (!isCardCaller() && (playbackController == null || !isReadyCaller())) {
            Log.w(TAG, "play_rejected_controller");
            return;
        }

        Intent control = new Intent(this, MusicService.class)
                .setAction(MusicService.CONTROL_INTENT)
                .putExtra(MusicService.COMMAND_EXTRA, command);
        try {
            startForegroundService(control);
            Log.i(TAG, "forwarded_to_trackplayer command=" + command);
        } catch (IllegalStateException | SecurityException e) {
            Log.w(TAG, "play_service_start_rejected", e);
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        String action = intent.getAction();
        if (CARD_ACTION.equals(action)) {
            Log.i(TAG, "bind_vivo_action");
            // The platform browser binder only recognizes its standard action.
            return super.onBind(new Intent(intent).setAction(SERVICE_INTERFACE));
        }
        if (SERVICE_INTERFACE.equals(action)) {
            Log.i(TAG, "bind_android_browser");
        }
        return super.onBind(intent);
    }

    @Override
    public BrowserRoot onGetRoot(String clientPackageName, int clientUid, Bundle rootHints) {
        if (!CARD.equals(clientPackageName)) return null;
        Log.i(TAG, "vivo_browser_connected");
        return new BrowserRoot("lx-vivo-probe", null);
    }

    @Override
    public void onLoadChildren(String parentId, Result<List<MediaItem>> result) {
        result.sendResult(Collections.emptyList());
    }

    @Override
    public void onDestroy() {
        if (probeSession != null) {
            LocalBroadcastManager.getInstance(this).unregisterReceiver(sessionChanged);
            if (playbackController != null) playbackController.unregisterCallback(playbackUpdates);
            probeSession.release();
        }
        super.onDestroy();
    }
}
