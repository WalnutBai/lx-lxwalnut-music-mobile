package com.guichaguri.trackplayer.service.metadata;

import static android.support.v4.media.MediaMetadataCompat.METADATA_KEY_ALBUM;
import static android.support.v4.media.MediaMetadataCompat.METADATA_KEY_ARTIST;
import static android.support.v4.media.MediaMetadataCompat.METADATA_KEY_ALBUM_ART_URI;
import static android.support.v4.media.MediaMetadataCompat.METADATA_KEY_DISPLAY_SUBTITLE;
import static android.support.v4.media.MediaMetadataCompat.METADATA_KEY_DISPLAY_TITLE;
import static android.support.v4.media.MediaMetadataCompat.METADATA_KEY_MEDIA_ID;
import static android.support.v4.media.MediaMetadataCompat.METADATA_KEY_DURATION;
import static android.support.v4.media.MediaMetadataCompat.METADATA_KEY_TITLE;

import android.annotation.SuppressLint;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.RatingCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationCompat.Action;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media.session.MediaButtonReceiver;
import androidx.media3.common.util.UnstableApi;

import com.bumptech.glide.Glide;
import com.bumptech.glide.RequestManager;
import com.bumptech.glide.request.target.CustomTarget;
import com.bumptech.glide.request.transition.Transition;
import com.facebook.react.views.imagehelper.ResourceDrawableIdHelper;
import com.guichaguri.trackplayer.R;
import com.guichaguri.trackplayer.service.MusicManager;
import com.guichaguri.trackplayer.service.MusicService;
import com.guichaguri.trackplayer.service.Utils;
import com.guichaguri.trackplayer.service.models.Track;
import com.guichaguri.trackplayer.service.models.TrackMetadata;
import com.guichaguri.trackplayer.service.player.ExoPlayback;

import java.util.ArrayList;
import java.util.List;

/**
 * @author Guichaguri
 */
@UnstableApi
public class MetadataManager {

    private final MusicService service;
    private final MediaSessionCompat session;

    private int ratingType = RatingCompat.RATING_NONE;
    private int forwardJumpInterval = 15;
    private int backwardJumpInterval = 15;
    private long actions = 0;
    private long compactActions = 0;
    private CustomTarget<Bitmap> artworkTarget;
    private NotificationCompat.Builder builder;
    private MediaMetadataCompat.Builder prevMetadata = null;
    private Uri prevArtwork = null;
    private Bitmap prevArtResource = null;

    private Action previousAction, rewindAction, playAction, pauseAction, stopAction, forwardAction, nextAction;

    @SuppressLint("UnspecifiedImmutableFlag")
    public MetadataManager(MusicService service, MusicManager manager) {
        this.service = service;

        String channel = Utils.getNotificationChannel(service);
        this.builder = new NotificationCompat.Builder(service, channel);
        this.session = new MediaSessionCompat(service, "TrackPlayer", null, null);

        session.setFlags(MediaSessionCompat.FLAG_HANDLES_QUEUE_COMMANDS);
        session.setCallback(new SearchSafeButtonEvents(service, manager) {
            @Override
            public void onPlay() {
                if (!service.handleSessionCommand("play")) super.onPlay();
            }

            @Override
            public void onPause() {
                if (!service.handleSessionCommand("pause")) super.onPause();
            }

            @Override
            public void onStop() {
                if (!service.handleSessionCommand("stop")) super.onStop();
            }

            @Override
            public void onSkipToNext() {
                if (!service.handleSessionCommand("next")) super.onSkipToNext();
            }

            @Override
            public void onSkipToPrevious() {
                if (!service.handleSessionCommand("previous")) super.onSkipToPrevious();
            }

            @Override
            public void onSkipToQueueItem(long id) {
                if (manager.getPlayback() != null) super.onSkipToQueueItem(id);
            }
        });

        Context context = service.getApplicationContext();
        String packageName = context.getPackageName();
        Intent openApp = context.getPackageManager().getLaunchIntentForPackage(packageName);

        if (openApp == null) {
            openApp = new Intent();
            openApp.setPackage(packageName);
            openApp.addCategory(Intent.CATEGORY_LAUNCHER);
        }

        // Prevent the app from launching a new instance
        openApp.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);

        // Add the Uri data so apps can identify that it was a notification click
        openApp.setAction(Intent.ACTION_VIEW);
        openApp.setData(Uri.parse("trackplayer://notification.click"));

        builder.setContentIntent(PendingIntent.getActivity(context, 0, openApp, PendingIntent.FLAG_CANCEL_CURRENT));

        builder.setSmallIcon(R.drawable.play);
        builder.setCategory(NotificationCompat.CATEGORY_TRANSPORT);

        // Stops the playback when the notification is swiped away
        builder.setDeleteIntent(MediaButtonReceiver.buildMediaButtonPendingIntent(service, PlaybackStateCompat.ACTION_STOP));

        // Make it visible in the lockscreen
        builder.setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
    }

    public MediaSessionCompat getSession() {
        return session;
    }

    public void prepareBrowserSession() {
        session.setPlaybackState(new PlaybackStateCompat.Builder()
                .setActions(PlaybackStateCompat.ACTION_PLAY)
                .setState(PlaybackStateCompat.STATE_PAUSED, 0, 0)
                .build());
    }

    public void resetBrowserSession() {
        if (artworkTarget != null) {
            Glide.with(service.getApplicationContext()).clear(artworkTarget);
            artworkTarget = null;
        }
        prevMetadata = null;
        prevArtwork = null;
        prevArtResource = null;
        session.setMetadata(null);
        setActive(false);
        prepareBrowserSession();
    }

    /**
     * Updates the metadata options
     * @param options The options
     */
    public void updateOptions(Bundle options) {
        List<Integer> capabilities = options.getIntegerArrayList("capabilities");
        List<Integer> notification = options.getIntegerArrayList("notificationCapabilities");
        List<Integer> compact = options.getIntegerArrayList("compactCapabilities");

        actions = 0;
        compactActions = 0;

        if(capabilities != null) {
            // Create the actions mask
            for(int cap : capabilities) actions |= cap;

            // If there is no notification capabilities defined, we'll show all capabilities available
            if(notification == null) notification = capabilities;

            // Initialize all actions based on the options

            previousAction = createAction(notification, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS, "Previous",
                    getIcon(options, "previousIcon", R.drawable.previous));
            rewindAction = createAction(notification, PlaybackStateCompat.ACTION_REWIND, "Rewind",
                    getIcon(options, "rewindIcon", R.drawable.rewind));
            playAction = createAction(notification, PlaybackStateCompat.ACTION_PLAY, "Play",
                    getIcon(options, "playIcon", R.drawable.play));
            pauseAction = createAction(notification, PlaybackStateCompat.ACTION_PAUSE, "Pause",
                    getIcon(options, "pauseIcon", R.drawable.pause));
            stopAction = createAction(notification, PlaybackStateCompat.ACTION_STOP, "Stop",
                    getIcon(options, "stopIcon", R.drawable.stop));
            forwardAction = createAction(notification, PlaybackStateCompat.ACTION_FAST_FORWARD, "Forward",
                    getIcon(options, "forwardIcon", R.drawable.forward));
            nextAction = createAction(notification, PlaybackStateCompat.ACTION_SKIP_TO_NEXT, "Next",
                    getIcon(options, "nextIcon", R.drawable.next));

            // Update the action mask for the compact view
            if(compact != null) {
                for(int cap : compact) compactActions |= cap;
            }
        }

        // Update the color
        builder.setColor(Utils.getInt(options, "color", NotificationCompat.COLOR_DEFAULT));

        // Update the icon
        builder.setSmallIcon(getIcon(options, "icon", R.drawable.play));

        // Update the jump interval
        forwardJumpInterval = Utils.getInt(options, "forwardJumpInterval", 15);
        backwardJumpInterval = Utils.getInt(options, "backwardJumpInterval", 15);

        // Update the rating type
        ratingType = Utils.getInt(options, "ratingType", RatingCompat.RATING_NONE);
        session.setRatingType(ratingType);

        updateNotification();
    }

    public int getRatingType() {
        return ratingType;
    }

    public int getForwardJumpInterval() {
        return forwardJumpInterval;
    }

    public int getBackwardJumpInterval() {
        return backwardJumpInterval;
    }

    public void removeNotifications() {
        String ns = Context.NOTIFICATION_SERVICE;
        Context context = service.getApplicationContext();
        NotificationManager manager = (NotificationManager) context.getSystemService(ns);
        manager.cancelAll();
    }

    /**
     * Updates the artwork
     * @param bitmap The new artwork
     */
    protected void updateArtwork(Bitmap bitmap) {
        if (prevMetadata == null) return;
        prevArtResource = bitmap;
        prevMetadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, bitmap);
        builder.setLargeIcon(bitmap);
        publishMetadata();
        updateNotification();
    }

    public void updateMetadata(ExoPlayback playback, TrackMetadata track, boolean isPlaying) {
        updateMetadata(playback, track, isPlaying, track.title, track.artist, track.album);
    }

    public void updateMetadata(ExoPlayback playback, TrackMetadata track, boolean isPlaying,
                               String notificationTitle, String notificationText, String notificationAlbum) {
        prevMetadata = track.toMediaMetadata();
        prevMetadata.putString(METADATA_KEY_DISPLAY_TITLE, track.title);
        prevMetadata.putString(METADATA_KEY_DISPLAY_SUBTITLE, track.artist);
        if (track.artwork != null) {
            prevMetadata.putString(METADATA_KEY_ALBUM_ART_URI, track.artwork.toString());
        }
        Track current = playback.getCurrentTrack();
        if (current != null) {
            prevMetadata.putString(METADATA_KEY_MEDIA_ID, current.originalItem.getString("musicId"));
        }

        RequestManager rm = Glide.with(service.getApplicationContext());
        if(artworkTarget != null) rm.clear(artworkTarget);

        if(track.artwork == null) {
            prevArtwork = null;
            builder.setLargeIcon((Bitmap) null);
        } else if (track.artwork.equals(prevArtwork) && prevArtResource != null) {
            prevMetadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, prevArtResource);
            builder.setLargeIcon(prevArtResource);
        } else {
            prevArtwork = track.artwork;
            prevArtResource = null;

            artworkTarget = rm.asBitmap()
                .load(track.artwork)
                .override(512, 512)
                .centerCrop()
                .into(new CustomTarget<Bitmap>() {
                    @Override
                    public void onResourceReady(@NonNull Bitmap resource, Transition<? super Bitmap> transition) {
                        if (!track.artwork.equals(prevArtwork)) return;
                        updateArtwork(resource);
                        artworkTarget = null;
                    }

                    @Override
                    public void onLoadCleared(@Nullable Drawable placeholder) { }
                });
        }

        builder.setContentTitle(notificationTitle);
        builder.setContentText(notificationText);
        builder.setSubText(notificationAlbum);

        updatePlayback(playback, isPlaying);
    }

    public void updateNowPlayingTitles(ExoPlayback playback, long duration, String title, String artist, String album) {
        if (prevMetadata == null) return;
        // Bluetooth lyrics may change the legacy title; keep the display fields stable.
        prevMetadata.putString(METADATA_KEY_TITLE, title);
        prevMetadata.putString(METADATA_KEY_ARTIST, artist);
        prevMetadata.putString(METADATA_KEY_ALBUM, album);
        if (duration > 0) {
            prevMetadata.putLong(METADATA_KEY_DURATION, duration);
        }
        publishMetadata();
        updatePlaybackState(playback);
    }

    private void publishMetadata() {
        if (prevMetadata != null) session.setMetadata(prevMetadata.build());
    }

    /**
     * Updates the playback state and notification buttons
     */
    @SuppressLint("RestrictedApi")
    public void updatePlayback(boolean playing) {
        List<Integer> compact = new ArrayList<>();
        builder.mActions.clear();

        // Adds the media buttons to the notification

        addAction(previousAction, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS, compact);
        addAction(rewindAction, PlaybackStateCompat.ACTION_REWIND, compact);

        if(playing) {
            addAction(pauseAction, PlaybackStateCompat.ACTION_PAUSE, compact);
        } else {
            addAction(playAction, PlaybackStateCompat.ACTION_PLAY, compact);
        }

        addAction(stopAction, PlaybackStateCompat.ACTION_STOP, compact);
        addAction(forwardAction, PlaybackStateCompat.ACTION_FAST_FORWARD, compact);
        addAction(nextAction, PlaybackStateCompat.ACTION_SKIP_TO_NEXT, compact);

        // Prevent the media style from being used in older Huawei devices that don't support custom styles
        if(!Build.MANUFACTURER.toLowerCase().contains("huawei") || Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {

            MediaStyle style = new MediaStyle();

            if(playing) {
                style.setShowCancelButton(false);
            } else {
                // Shows the cancel button on pre-lollipop versions due to a bug
                style.setShowCancelButton(true);
                style.setCancelButtonIntent(MediaButtonReceiver.buildMediaButtonPendingIntent(service,
                        PlaybackStateCompat.ACTION_STOP));
            }

            // Links the media session
            style.setMediaSession(session.getSessionToken());

            // Updates the compact media buttons for the notification
            if (!compact.isEmpty()) {
                int[] compactIndexes = new int[compact.size()];

                for (int i = 0; i < compact.size(); i++) compactIndexes[i] = compact.get(i);

                style.setShowActionsInCompactView(compactIndexes);
            }

            builder.setStyle(style);

        }

        // updatePlaybackState(playback);
        // updateNotification();
    }

    @SuppressLint("RestrictedApi")
    public void updatePlayback(ExoPlayback playback, boolean playing) {
        updatePlayback(playing);
        publishMetadata();
        updatePlaybackState(playback);
        updateNotification();
    }

    /**
     * Updates the playback state
     * @param playback The player
     */
    private void updatePlaybackState(ExoPlayback playback) {
        // Updates the media session state
        PlaybackStateCompat.Builder pb = new PlaybackStateCompat.Builder();
        pb.setActions(actions);
        pb.setState(playback.getState(), playback.getPosition(), playback.getRate());
        pb.setBufferedPosition(playback.getBufferedPosition());

        session.setPlaybackState(pb.build());
    }

    public void setActive(boolean active) {
        if (session.isActive() == active) return;
        this.session.setActive(active);

        updateNotification();
    }

    public void destroy() {
        service.stopForeground(true);

        session.setActive(false);
        session.release();
    }

    private void updateNotification() {
        if(session.isActive()) {
            service.startForeground(1, builder.build());
        } else {
            service.stopForeground(true);
        }
    }

    private int getIcon(Bundle options, String propertyName, int defaultIcon) {
        if(!options.containsKey(propertyName)) return defaultIcon;

        Bundle bundle = options.getBundle(propertyName);
        if(bundle == null) return defaultIcon;

        ResourceDrawableIdHelper helper = ResourceDrawableIdHelper.getInstance();
        int icon = helper.getResourceDrawableId(service, bundle.getString("uri"));
        if(icon == 0) return defaultIcon;

        return icon;
    }

    private Action createAction(List<Integer> caps, long action, String title, int icon) {
        if(!caps.contains((int)action)) return null;

        return new Action(icon, title, MediaButtonReceiver.buildMediaButtonPendingIntent(service, action));
    }

    @SuppressLint("RestrictedApi")
    private void addAction(Action action, long id, List<Integer> compact) {
        if(action == null) return;

        if((compactActions & id) != 0) compact.add(builder.mActions.size());
        builder.mActions.add(action);
    }

}
