package com.guichaguri.trackplayer.service.metadata;

import android.os.Bundle;

import androidx.media3.common.util.UnstableApi;

import com.guichaguri.trackplayer.service.MusicManager;
import com.guichaguri.trackplayer.service.MusicService;

@UnstableApi
class SearchSafeButtonEvents extends ButtonEvents {

    SearchSafeButtonEvents(MusicService service, MusicManager manager) {
        super(service, manager);
    }

    @Override
    public void onPlayFromSearch(String query, Bundle extras) {
        // The transport allows the caller to omit extras; TrackPlayer expects a Bundle.
        super.onPlayFromSearch(query, extras == null ? Bundle.EMPTY : extras);
    }
}
