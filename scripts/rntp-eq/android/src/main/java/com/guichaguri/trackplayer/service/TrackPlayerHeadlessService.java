package com.guichaguri.trackplayer.service;

import android.content.Intent;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.jstasks.HeadlessJsTaskConfig;

import javax.annotation.Nullable;

/** Private React Native launcher; playback and the media session stay in MusicService. */
public final class TrackPlayerHeadlessService extends HeadlessJsTaskService {
    static final String EXTERNAL_CONTROL = "externalControl";

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        super.onStartCommand(intent, flags, startId);
        // A new process has no pending playback command to replay.
        return START_NOT_STICKY;
    }

    @Nullable
    @Override
    protected HeadlessJsTaskConfig getTaskConfig(Intent intent) {
        if (intent == null) return null;
        WritableMap data = Arguments.createMap();
        data.putBoolean(EXTERNAL_CONTROL, intent.getBooleanExtra(EXTERNAL_CONTROL, false));
        return new HeadlessJsTaskConfig("TrackPlayer", data, 0, true);
    }

    @Override
    public void onHeadlessJsTaskFinish(int taskId) {
        // MusicService owns the launcher lifetime.
    }
}
