package com.lxwalnut.music.mobile.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.util.Log;
import android.widget.RemoteViews;

import com.lxwalnut.music.mobile.R;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MusicWidgetProvider4x2 extends AppWidgetProvider {

    private static final String TAG = "MusicWidget4x2";
    public static final String ACTION_PLAY_PAUSE = "com.lxwalnut.music.mobile.widget.PLAY_PAUSE";
    public static final String ACTION_PREV = "com.lxwalnut.music.mobile.widget.PREV";
    public static final String ACTION_NEXT = "com.lxwalnut.music.mobile.widget.NEXT";
    public static final String ACTION_UPDATE_WIDGET = "com.lxwalnut.music.mobile.widget.UPDATE";

    // Internal actions to forward to JS to avoid loop
    public static final String INTERNAL_ACTION_PLAY_PAUSE = "com.lxwalnut.music.mobile.widget.INTERNAL_PLAY_PAUSE";
    public static final String INTERNAL_ACTION_PREV = "com.lxwalnut.music.mobile.widget.INTERNAL_PREV";
    public static final String INTERNAL_ACTION_NEXT = "com.lxwalnut.music.mobile.widget.INTERNAL_NEXT";

    private static final String PREFS_NAME = "MusicWidget4x2Prefs";
    private static final String KEY_TITLE = "widget_title";
    private static final String KEY_ARTIST = "widget_artist";
    private static final String KEY_ALBUM = "widget_album";
    private static final String KEY_IS_PLAYING = "widget_is_playing";
    private static final String KEY_ARTWORK_URL = "widget_artwork_url";
    private static final String KEY_POSITION = "widget_position";
    private static final String KEY_DURATION = "widget_duration";

    private static final ExecutorService executor = Executors.newSingleThreadExecutor();
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId);
        }
    }

    // Only our own process may drive playback through the widget buttons.
    // APPWIDGET_UPDATE / ACTION_UPDATE_WIDGET come from the system and are never
    // uid-checked; a signature-permission approach would block the system's own
    // broadcasts, so the check lives here instead of in the manifest.
    private boolean isTrustedControlSender() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return true;
        return getSentFromUid() == Process.myUid();
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        if (action == null) return;

        switch (action) {
            case ACTION_PLAY_PAUSE:
            case ACTION_PREV:
            case ACTION_NEXT:
                if (!isTrustedControlSender()) {
                    Log.w(TAG, "dropped widget control action from uid=" + (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE ? getSentFromUid() : -1));
                    break;
                }
                // Forward the action to the music service via INTERNAL broadcast
                String internalAction = action.replace("widget.", "widget.INTERNAL_");
                Intent serviceIntent = new Intent(internalAction);
                serviceIntent.setPackage(context.getPackageName());
                context.sendBroadcast(serviceIntent);
                break;
            case ACTION_UPDATE_WIDGET:
                String title = intent.getStringExtra("title");
                String artist = intent.getStringExtra("artist");
                String album = intent.getStringExtra("album");
                boolean isPlaying = intent.getBooleanExtra("isPlaying", false);
                String artworkUrl = intent.getStringExtra("artworkUrl");
                double position = intent.getDoubleExtra("position", 0);
                double duration = intent.getDoubleExtra("duration", 0);

                // Save to prefs for when widget is recreated
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

                String oldTitle = prefs.getString(KEY_TITLE, null);
                String oldArtist = prefs.getString(KEY_ARTIST, null);
                String oldArtwork = prefs.getString(KEY_ARTWORK_URL, null);
                boolean metaChanged = !safeEquals(title, oldTitle)
                        || !safeEquals(artist, oldArtist)
                        || !safeEquals(artworkUrl, oldArtwork);

                SharedPreferences.Editor editor = prefs.edit();
                if (title != null) editor.putString(KEY_TITLE, title);
                if (artist != null) editor.putString(KEY_ARTIST, artist);
                if (album != null) editor.putString(KEY_ALBUM, album);
                editor.putBoolean(KEY_IS_PLAYING, isPlaying);
                if (artworkUrl != null) editor.putString(KEY_ARTWORK_URL, artworkUrl);
                editor.putLong(KEY_POSITION, (long) position);
                editor.putLong(KEY_DURATION, (long) duration);
                editor.apply();

                Log.i(TAG, "Widget4x2 event=update_receive title=" + title
                        + " artworkUrl=" + artworkUrl
                        + " isPlaying=" + isPlaying
                        + " metaChanged=" + metaChanged);

                // Update all widget instances
                AppWidgetManager manager = AppWidgetManager.getInstance(context);
                ComponentName widget = new ComponentName(context, MusicWidgetProvider4x2.class);
                int[] ids = manager.getAppWidgetIds(widget);
                for (int id : ids) {
                    if (metaChanged) {
                        updateWidget(context, manager, id);
                    } else {
                        updateProgress(context, manager, id);
                    }
                }
                break;
        }
    }

    private void updateWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_music_4x2);

        // Read saved state
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String title = prefs.getString(KEY_TITLE, "LX-X Music");
        String artist = prefs.getString(KEY_ARTIST, "未在播放");
        String album = prefs.getString(KEY_ALBUM, null);
        boolean isPlaying = prefs.getBoolean(KEY_IS_PLAYING, false);
        String artworkUrl = prefs.getString(KEY_ARTWORK_URL, null);
        long position = prefs.getLong(KEY_POSITION, 0);
        long duration = prefs.getLong(KEY_DURATION, 0);

        // Set texts (4x2 shows title + artist + album)
        views.setTextViewText(R.id.widget_song_title, title);
        views.setTextViewText(R.id.widget_song_artist, artist);
        views.setTextViewText(R.id.widget_song_album, album != null && !album.isEmpty() ? album : "未知专辑");

        // Set play/pause icon and progress
        views.setImageViewResource(R.id.widget_btn_play,
                isPlaying ? R.drawable.widget_ic_pause : R.drawable.widget_ic_play);
        setProgress(views, position, duration);

        // Set default rounded artwork (the XML src is a square launcher icon)
        Bitmap defaultArt = getDefaultRoundedArtwork(context, 128, 128 * 0.20f);
        if (defaultArt != null) {
            views.setImageViewBitmap(R.id.widget_album_art, defaultArt);
        }

        // Set button click intents
        views.setOnClickPendingIntent(R.id.widget_btn_prev, getPendingIntent(context, ACTION_PREV));
        views.setOnClickPendingIntent(R.id.widget_btn_play, getPendingIntent(context, ACTION_PLAY_PAUSE));
        views.setOnClickPendingIntent(R.id.widget_btn_next, getPendingIntent(context, ACTION_NEXT));

        // Click on widget body to open the app
        Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launchIntent != null) {
            PendingIntent launchPending = PendingIntent.getActivity(context, 0, launchIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            views.setOnClickPendingIntent(R.id.widget_info, launchPending);
            views.setOnClickPendingIntent(R.id.widget_album_art, launchPending);
        }

        // Update immediately with text first
        appWidgetManager.updateAppWidget(appWidgetId, views);
        Log.i(TAG, "Widget4x2 event=full_refresh widgetId=" + appWidgetId
                + " title=" + title
                + " artworkUrl=" + artworkUrl
                + " willLoadArtwork=" + (artworkUrl != null && !artworkUrl.isEmpty()));

        // Load artwork asynchronously
        if (artworkUrl != null && !artworkUrl.isEmpty()) {
            loadArtworkAsync(context, appWidgetManager, appWidgetId, artworkUrl);
        }
    }

    /**
     * Cheap partial update: only progress bar + play/pause icon (called on every progress sync)
     */
    private void updateProgress(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean isPlaying = prefs.getBoolean(KEY_IS_PLAYING, false);
        long position = prefs.getLong(KEY_POSITION, 0);
        long duration = prefs.getLong(KEY_DURATION, 0);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_music_4x2);
        views.setImageViewResource(R.id.widget_btn_play,
                isPlaying ? R.drawable.widget_ic_pause : R.drawable.widget_ic_play);
        setProgress(views, position, duration);
        appWidgetManager.partiallyUpdateAppWidget(appWidgetId, views);
    }

    private void setProgress(RemoteViews views, long position, long duration) {
        int max = (int) Math.max(duration, 1);
        int progress = (int) Math.max(position, 0);
        views.setProgressBar(R.id.widget_progress, max, progress, false);
    }

    private static Bitmap getDefaultRoundedArtwork(Context context, int sizePx, float radiusPx) {
        try {
            Drawable drawable = context.getDrawable(R.mipmap.ic_launcher);
            if (drawable == null) return null;
            int w = drawable.getIntrinsicWidth();
            int h = drawable.getIntrinsicHeight();
            if (w <= 0 || h <= 0) return null;
            Bitmap bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);
            drawable.setBounds(0, 0, w, h);
            drawable.draw(canvas);
            Bitmap scaled = Bitmap.createScaledBitmap(bitmap, sizePx, sizePx, true);
            if (scaled != bitmap) bitmap.recycle();
            Bitmap rounded = getRoundedBitmap(scaled, radiusPx);
            if (rounded != scaled) scaled.recycle();
            return rounded;
        } catch (Exception e) {
            Log.e(TAG, "Failed to load default artwork: " + e.getMessage());
            return null;
        }
    }

    private static Bitmap getRoundedBitmap(Bitmap bitmap, float radiusPx) {
        Bitmap output = Bitmap.createBitmap(bitmap.getWidth(), bitmap.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(output);
        Paint paint = new Paint();
        paint.setAntiAlias(true);
        Rect rect = new Rect(0, 0, bitmap.getWidth(), bitmap.getHeight());
        RectF rectF = new RectF(rect);
        canvas.drawRoundRect(rectF, radiusPx, radiusPx, paint);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        canvas.drawBitmap(bitmap, null, rect, paint);
        return output;
    }

    private void loadArtworkAsync(Context context, AppWidgetManager appWidgetManager, int appWidgetId, String artworkUrl) {
        Log.i(TAG, "Widget4x2 event=artwork_load_start widgetId=" + appWidgetId + " url=" + artworkUrl);
        executor.execute(() -> {
            try {
                Bitmap bitmap = null;
                if (artworkUrl.startsWith("http://") || artworkUrl.startsWith("https://")) {
                    URL url = new URL(artworkUrl);
                    HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                    conn.setConnectTimeout(5000);
                    conn.setReadTimeout(5000);
                    int code = conn.getResponseCode();
                    Log.i(TAG, "Widget4x2 event=artwork_http_response code=" + code
                            + " contentType=" + conn.getContentType()
                            + " length=" + conn.getContentLength()
                            + " url=" + artworkUrl);
                    if (code >= 200 && code < 300) {
                        InputStream input = conn.getInputStream();
                        bitmap = BitmapFactory.decodeStream(input);
                        input.close();
                    } else {
                        InputStream err = conn.getErrorStream();
                        if (err != null) err.close();
                    }
                    conn.disconnect();
                } else if (artworkUrl.startsWith("file://")) {
                    String path = artworkUrl.replace("file://", "");
                    java.io.File f = new java.io.File(path);
                    Log.i(TAG, "Widget4x2 event=artwork_file_check path=" + path
                            + " exists=" + f.exists() + " canRead=" + f.canRead()
                            + " length=" + (f.exists() ? f.length() : -1));
                    bitmap = BitmapFactory.decodeFile(path);
                } else {
                    java.io.File f = new java.io.File(artworkUrl);
                    Log.i(TAG, "Widget4x2 event=artwork_file_check path=" + artworkUrl
                            + " exists=" + f.exists() + " canRead=" + f.canRead()
                            + " length=" + (f.exists() ? f.length() : -1));
                    bitmap = BitmapFactory.decodeFile(artworkUrl);
                }

                if (bitmap == null) {
                    Log.w(TAG, "Widget4x2 event=artwork_decode_null url=" + artworkUrl);
                    return;
                }
                Log.i(TAG, "Widget4x2 event=artwork_decoded width=" + bitmap.getWidth()
                        + " height=" + bitmap.getHeight());

                // Scale down to save memory
                int size = 128;
                Bitmap scaled = Bitmap.createScaledBitmap(bitmap, size, size, true);
                if (scaled != bitmap) bitmap.recycle();
                Bitmap rounded = getRoundedBitmap(scaled, size * 0.20f);
                if (rounded != scaled) scaled.recycle();

                final Bitmap finalBitmap = rounded;
                mainHandler.post(() -> {
                    RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_music_4x2);
                    views.setImageViewBitmap(R.id.widget_album_art, finalBitmap);
                    appWidgetManager.partiallyUpdateAppWidget(appWidgetId, views);
                    Log.i(TAG, "Widget4x2 event=artwork_partial_applied widgetId=" + appWidgetId);
                });
            } catch (Exception e) {
                Log.e(TAG, "Widget4x2 event=artwork_load_failed url=" + artworkUrl, e);
            }
        });
    }

    private PendingIntent getPendingIntent(Context context, String action) {
        Intent intent = new Intent(context, MusicWidgetProvider4x2.class);
        intent.setAction(action);
        return PendingIntent.getBroadcast(context, action.hashCode(), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * Safe equality check for potentially null strings
     */
    private static boolean safeEquals(String a, String b) {
        if (a == b) return true;
        if (a == null || b == null) return false;
        return a.equals(b);
    }
}
