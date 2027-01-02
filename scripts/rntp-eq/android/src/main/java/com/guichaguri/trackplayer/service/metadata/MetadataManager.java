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
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * @author Guichaguri
 */
@UnstableApi
public class MetadataManager {

    private static volatile MetadataManager instance = null;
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

    // [vivo-car-lyric] 大组件读 LYRICS_WHOLE，中/小组件读 LYRICS_LINE + extras.LYRIC
    private static final String VIVO_CAR_LYRICS_WHOLE = "ucar.media.metadata.LYRICS_WHOLE";
    private static final String VIVO_CAR_LYRICS_LINE = "ucar.media.metadata.LYRICS_LINE";
    private static final String VIVO_CAR_EXTRAS_LYRIC = "music.media.extras.LYRIC";
    private static final String VIVO_CAR_COLLECT_STATE = "ucar.media.metadata.COLLECT_STATE";
    private static volatile String wholeLyrics = null;
    private static volatile String wholeLyricsTitle = null;
    private static volatile String currentLyricLine = null;
    // 手机系统级歌词行（通知栏 / 锁屏 / 原子岛 / 状态栏歌词），与车载标题栏解耦
    private static volatile String notificationLyricLine = null;
    private static volatile String collectState = "0";
    private static final Pattern ENHANCED_LINE = Pattern.compile("\\[(\\d+),(\\d+)\\]([^\\[]*)");
    private static final Pattern ENHANCED_WORD = Pattern.compile("\\(\\d+,\\d+,\\d+\\)([^\\(]*)");

    /**
     * [vivo-car-lyric] 对齐 vivo 音乐 refreshLyricWithEvent：整曲 LRC 写入 MediaSession，
     * 宿主 wc.a.J 对 com.tencent.qqmusiccar / com.netease.cloudmusic.iot 读取
     * android.media.metadata.LYRIC 覆盖 wc.a.l；空串不清空已缓存整曲，避免大组件退化成「大封面+一行歌词」。
     */
    public static void setWholeLyrics(String lrc, String title) {
        if (lrc == null || lrc.isEmpty()) return;
        // 宿主 LyricParseManager(cf.e) 仅解析 [mm:ss.xx] 标准 LRC 与 {"t":..,"c":[..]} JSON 歌词，
        // 逐字歌词 [ms,ms](ms,dur,flag)字 会被完全丢弃，下发前转换为宿主可解析的标准 LRC。
        String normalized = normalizeCarLyrics(lrc);
        wholeLyrics = normalized;
        wholeLyricsTitle = title;
        MetadataManager mgr = instance;
        if (mgr == null) return;
        String currentTitle = mgr.currentMetadataTitle();
        boolean matches = title == null || title.isEmpty() || titleMatches(currentTitle, title);
        // JS 的 setLyric 可能早于 RNTP updateMetadata 到达：歌名未对齐时只缓存，
        // 等 updateMetadata 切到该歌时再随 metadata 一起下发，避免整曲 LRC 挂到上一首歌标题。
        if (matches) mgr.publishMetadata();
    }

    private String currentMetadataTitle() {
        if (prevMetadata == null) return null;
        MediaMetadataCompat built = prevMetadata.build();
        // 系统级歌词行会覆写 TITLE，真实歌名始终保存在 DISPLAY_TITLE
        String realTitle = built.getString(MediaMetadataCompat.METADATA_KEY_DISPLAY_TITLE);
        return (realTitle == null || realTitle.isEmpty())
            ? built.getString(MediaMetadataCompat.METADATA_KEY_TITLE) : realTitle;
    }

    private static boolean titleMatches(String a, String b) {
        if (a == null || b == null) return false;
        String x = a.trim();
        String y = b.trim();
        if (x.isEmpty() || y.isEmpty()) return false;
        return x.equals(y) || x.contains(y) || y.contains(x);
    }

    private static String normalizeCarLyrics(String lrc) {
        if (lrc == null || lrc.isEmpty()) return lrc;
        String trimmed = lrc.trim();
        if (trimmed.startsWith("{")) return lrc;
        Matcher lineMatcher = ENHANCED_LINE.matcher(lrc);
        if (!lineMatcher.find()) return lrc;
        StringBuilder out = new StringBuilder();
        int cursor = 0;
        do {
            int start = lineMatcher.start();
            appendStandardLines(out, lrc.substring(cursor, start));
            long startMs = Long.parseLong(lineMatcher.group(1));
            String text = extractEnhancedText(lineMatcher.group(3));
            if (!text.isEmpty()) appendLrcLine(out, startMs, text);
            cursor = lineMatcher.end();
        } while (lineMatcher.find());
        appendStandardLines(out, lrc.substring(cursor));
        return out.length() == 0 ? lrc : out.toString();
    }

    private static String extractEnhancedText(String body) {
        Matcher wordMatcher = ENHANCED_WORD.matcher(body);
        StringBuilder sb = new StringBuilder();
        while (wordMatcher.find()) sb.append(wordMatcher.group(1));
        if (sb.length() == 0) return body.replaceAll("\\(\\d+,\\d+,\\d+\\)", "").trim();
        return sb.toString().trim();
    }

    private static void appendLrcLine(StringBuilder out, long ms, String text) {
        long totalSec = ms / 1000;
        out.append('[')
            .append(String.format(Locale.US, "%02d:%02d.%02d", totalSec / 60, totalSec % 60, (ms % 1000) / 10))
            .append(']').append(text).append('\n');
    }

    private static void appendStandardLines(StringBuilder out, String chunk) {
        if (chunk == null || chunk.isEmpty()) return;
        for (String line : chunk.split("\n")) {
            String t = line.trim();
            if (!t.isEmpty() && t.startsWith("[") && t.contains("]")) out.append(t).append('\n');
        }
    }

    /** 逐句歌词写入 MediaSession extras + LYRICS_LINE，供车载中/小组件单行滚动 */
    public static void setCurrentLyricLine(String line) {
        currentLyricLine = (line == null || line.isEmpty()) ? null : line;
        if (currentLyricLine == null) return;
        MetadataManager mgr = instance;
        if (mgr == null || mgr.session == null) return;
        Bundle extras = new Bundle();
        extras.putString(VIVO_CAR_EXTRAS_LYRIC, currentLyricLine);
        mgr.session.setExtras(extras);
        mgr.publishMetadata();
    }

    /**
     * 系统级歌词行（锁屏 / 原子岛 / 状态栏歌词 / 通知栏）：
     * 仅覆写 MediaSession TITLE/ARTIST 为歌词行与「歌名 - 歌手」，
     * DISPLAY_TITLE / DISPLAY_SUBTITLE 始终保留真实歌名 / 歌手供车载组件读取。
     */
    public static void setNotificationLyricLine(String line) {
        MetadataManager mgr = instance;
        if (mgr == null || mgr.session == null) return;
        String next = (line == null || line.isEmpty()) ? null : line;
        String prev = notificationLyricLine;
        if (prev == null ? next == null : prev.equals(next)) return;
        notificationLyricLine = next;
        String song = mgr.prevMetadata == null ? null : mgr.currentMetadataTitle();
        String singer = mgr.prevMetadata == null ? null
            : mgr.prevMetadata.build().getString(MediaMetadataCompat.METADATA_KEY_DISPLAY_SUBTITLE);
        mgr.applyNotificationText(song, singer, null);
        mgr.updateNotification();
        // 同步刷新 MediaSession TITLE/ARTIST，恢复锁屏、原子岛、状态栏歌词
        mgr.publishMetadata();
    }

    private void applyNotificationText(String title, String artist, String album) {
        String line = notificationLyricLine;
        if (line != null && !line.isEmpty()) {
            builder.setContentTitle(line);
            String song = title == null ? "" : title;
            String singer = artist == null ? "" : artist;
            builder.setContentText(singer.isEmpty() ? song : song + " - " + singer);
        } else {
            builder.setContentTitle(title);
            builder.setContentText(artist);
        }
        if (album != null) builder.setSubText(album);
    }

    /** 同步本地「我的收藏」状态到车载组件收藏按钮（"1" 已收藏 / "0" 未收藏） */
    public static void setCollectState(boolean collected) {
        collectState = collected ? "1" : "0";
        MetadataManager mgr = instance;
        if (mgr != null) mgr.publishMetadata();
    }

    /** 系统级歌词（锁屏 / 原子岛 / 状态栏歌词 / 通知栏）读 MediaSession TITLE/ARTIST；
     *  DISPLAY_TITLE / DISPLAY_SUBTITLE 保留真实歌名 / 歌手，供车载标题栏解析，二者互不干扰。 */
    private static void applySystemLyric(MediaMetadataCompat.Builder metadata) {
        String line = notificationLyricLine;
        if (line == null || line.isEmpty()) return;
        MediaMetadataCompat built = metadata.build();
        String song = built.getString(MediaMetadataCompat.METADATA_KEY_DISPLAY_TITLE);
        String singer = built.getString(MediaMetadataCompat.METADATA_KEY_DISPLAY_SUBTITLE);
        if (song == null || song.isEmpty()) song = built.getString(MediaMetadataCompat.METADATA_KEY_TITLE);
        if (singer == null || singer.isEmpty()) singer = built.getString(MediaMetadataCompat.METADATA_KEY_ARTIST);
        String songText = song == null ? "" : song;
        String artistText = (singer == null || singer.isEmpty()) ? songText : songText + " - " + singer;
        metadata.putString(MediaMetadataCompat.METADATA_KEY_TITLE, line);
        metadata.putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artistText);
    }

    private static MediaMetadataCompat.Builder withCarFields(MediaMetadataCompat.Builder metadata, String whole) {
        applySystemLyric(metadata);
        if (whole != null) {
            metadata.putString(VIVO_CAR_LYRICS_WHOLE, whole);
            // 宿主 wc.a.J 对 com.tencent.qqmusiccar / com.netease.cloudmusic.iot 用此字段覆盖 wc.a.l
            metadata.putString("android.media.metadata.LYRIC", whole);
        }
        if (currentLyricLine != null) {
            metadata.putString(VIVO_CAR_LYRICS_LINE, currentLyricLine);
        }
        metadata.putString(VIVO_CAR_COLLECT_STATE, collectState);
        return metadata;
    }

    @SuppressLint("UnspecifiedImmutableFlag")
    public MetadataManager(MusicService service, MusicManager manager) {
        this.service = service;
        instance = this;

        String channel = Utils.getNotificationChannel(service);
        this.builder = new NotificationCompat.Builder(service, channel);
        this.session = new MediaSessionCompat(service, "TrackPlayer", null, null);

        session.setFlags(MediaSessionCompat.FLAG_HANDLES_QUEUE_COMMANDS
                | MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS
                | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS);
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
        // [vivo-car-lyric] 按歌名匹配决定是否保留整曲，切歌时清空逐行歌词与 extras
        boolean wholeMatches = wholeLyricsTitle == null || wholeLyricsTitle.isEmpty()
            || titleMatches(track.title, wholeLyricsTitle);
        if (!wholeMatches) {
            wholeLyrics = null;
            wholeLyricsTitle = null;
        }
        currentLyricLine = null;
        notificationLyricLine = null;
        session.setExtras(new Bundle());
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

        applyNotificationText(notificationTitle, notificationText, notificationAlbum);

        updatePlayback(playback, isPlaying);
    }

    public void updateNowPlayingTitles(ExoPlayback playback, long duration, String title, String artist, String album) {
        if (prevMetadata == null) return;
        // [vivo-car-lyric] 保持真实歌名/歌手，避免蓝牙歌词改写主 MediaSession 的标题栏
        prevMetadata.putString(METADATA_KEY_TITLE, title);
        prevMetadata.putString(METADATA_KEY_DISPLAY_TITLE, title);
        prevMetadata.putString(METADATA_KEY_DISPLAY_SUBTITLE, artist);
        prevMetadata.putString(METADATA_KEY_ARTIST, artist);
        prevMetadata.putString(METADATA_KEY_ALBUM, album);
        if (duration > 0) {
            prevMetadata.putLong(METADATA_KEY_DURATION, duration);
        }
        publishMetadata();
        updatePlaybackState(playback);
    }

    private void publishMetadata() {
        if (prevMetadata == null) return;
        String title = currentMetadataTitle();
        String t = wholeLyricsTitle;
        // 仅在整曲歌词已与当前歌名对齐时下发，避免切歌时序导致整曲 LRC 挂到上一首歌标题
        String whole = (wholeLyrics != null && (t == null || t.isEmpty() || titleMatches(title, t)))
            ? wholeLyrics : null;
        session.setMetadata(withCarFields(prevMetadata, whole).build());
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

        instance = null;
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
