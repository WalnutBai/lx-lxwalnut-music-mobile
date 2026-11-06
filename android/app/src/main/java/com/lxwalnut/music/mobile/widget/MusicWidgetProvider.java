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

public class MusicWidgetProvider extends AppWidgetProvider {

    private static final String TAG = "MusicWidget";
    public static final String ACTION_PLAY_PAUSE = "com.lxwalnut.music.mobile.widget.PLAY_PAUSE";
    public static final String ACTION_PREV = "com.lxwalnut.music.mobile.widget.PREV";
    public static final String ACTION_NEXT = "com.lxwalnut.music.mobile.widget.NEXT";
    public static final String ACTION_UPDATE_WIDGET = "com.lxwalnut.music.mobile.widget.UPDATE";

    // Internal actions to forward to JS to avoid loop
    public static final String INTERNAL_ACTION_PLAY_PAUSE = "com.lxwalnut.music.mobile.widget.INTERNAL_PLAY_PAUSE";
    public static final String INTERNAL_ACTION_PREV = "com.lxwalnut.music.mobile.widget.INTERNAL_PREV";
    public static final String INTERNAL_ACTION_NEXT = "com.lxwalnut.music.mobile.widget.INTERNAL_NEXT";

    private static final String PREFS_NAME = "MusicWidgetPrefs";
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
                // Only do a full refresh when metadata actually changed; otherwise just the play icon
                boolean metaChanged = (title != null && !title.equals(prefs.getString(KEY_TITLE, null)))
                        || (artist != null && !artist.equals(prefs.getString(KEY_ARTIST, null)))
                        || (artworkUrl != null && !artworkUrl.equals(prefs.getString(KEY_ARTWORK_URL, null)));

                SharedPreferences.Editor editor = prefs.edit();
                if (title != null) editor.putString(KEY_TITLE, title);
                if (artist != null) editor.putString(KEY_ARTIST, artist);
                if (album != null) editor.putString(KEY_ALBUM, album);
                editor.putBoolean(KEY_IS_PLAYING, isPlaying);
                if (artworkUrl != null) editor.putString(KEY_ARTWORK_URL, artworkUrl);
                editor.putLong(KEY_POSITION, (long) position);
                editor.putLong(KEY_DURATION, (long) duration);
                editor.apply();

                // Update all widget instances
                AppWidgetManager manager = AppWidgetManager.getInstance(context);
                ComponentName widget = new ComponentName(context, MusicWidgetProvider.class);
                int[] ids = manager.getAppWidgetIds(widget);
                for (int id : ids) {
                    if (metaChanged) {
                        updateWidget(context, manager, id);
                    } else {
                        updatePlayIcon(context, manager, id);
                    }
                }
                break;
        }
    }

    private void updateWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_music_4x1);

        // Read saved state
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String title = prefs.getString(KEY_TITLE, "LX-X Music");
        String artist = prefs.getString(KEY_ARTIST, "未在播放");
        boolean isPlaying = prefs.getBoolean(KEY_IS_PLAYING, false);
        String artworkUrl = prefs.getString(KEY_ARTWORK_URL, null);

        // Set text (4x1 keeps showing "artist · album" in the artist line)
        String album = prefs.getString(KEY_ALBUM, null);
        String artistText = (album != null && !album.isEmpty()) ? artist + " · " + album : artist;
        views.setTextViewText(R.id.widget_song_title, title);
        views.setTextViewText(R.id.widget_song_artist, artistText);

        // Set play/pause icon
        views.setImageViewResource(R.id.widget_btn_play,
                isPlaying ? R.drawable.widget_ic_pause : R.drawable.widget_ic_play);

        // Set default rounded artwork (the XML src is a square launcher icon)
        Bitmap defaultArt = getDefaultRoundedArtwork(context, 128, 128 * 0.12f);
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

        // Load artwork asynchronously
        if (artworkUrl != null && !artworkUrl.isEmpty()) {
            loadArtworkAsync(context, appWidgetManager, appWidgetId, artworkUrl);
        }
    }

    /**
     * Cheap partial update: only the play/pause icon (called on every progress sync)
     */
    private void updatePlayIcon(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean isPlaying = prefs.getBoolean(KEY_IS_PLAYING, false);
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_music_4x1);
        views.setImageViewResource(R.id.widget_btn_play,
                isPlaying ? R.drawable.widget_ic_pause : R.drawable.widget_ic_play);
        appWidgetManager.partiallyUpdateAppWidget(appWidgetId, views);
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
        executor.execute(() -> {
            try {
                Bitmap bitmap;
                if (artworkUrl.startsWith("http://") || artworkUrl.startsWith("https://")) {
                    URL url = new URL(artworkUrl);
                    HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                    conn.setDoInput(true);
                    conn.setConnectTimeout(5000);
                    conn.setReadTimeout(5000);
                    conn.connect();
                    InputStream input = conn.getInputStream();
                    bitmap = BitmapFactory.decodeStream(input);
                    input.close();
                    conn.disconnect();
                } else if (artworkUrl.startsWith("file://")) {
                    String path = artworkUrl.replace("file://", "");
                    bitmap = BitmapFactory.decodeFile(path);
                } else {
                    bitmap = BitmapFactory.decodeFile(artworkUrl);
                }

                if (bitmap != null) {
                    // Scale down to save memory
                    int size = 128;
                    Bitmap scaled = Bitmap.createScaledBitmap(bitmap, size, size, true);
                    if (scaled != bitmap) bitmap.recycle();
                    Bitmap rounded = getRoundedBitmap(scaled, size * 0.12f);
                    if (rounded != scaled) scaled.recycle();

                    final Bitmap finalBitmap = rounded;
                    mainHandler.post(() -> {
                        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_music_4x1);
                        views.setImageViewBitmap(R.id.widget_album_art, finalBitmap);
                        appWidgetManager.partiallyUpdateAppWidget(appWidgetId, views);
                    });
                }
            } catch (Exception e) {
                Log.e(TAG, "Failed to load artwork: " + e.getMessage());
            }
        });
    }

    private PendingIntent getPendingIntent(Context context, String action) {
        Intent intent = new Intent(context, MusicWidgetProvider.class);
        intent.setAction(action);
        return PendingIntent.getBroadcast(context, action.hashCode(), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * Static helper to update all widgets (4x1 + 4x2) from anywhere in the app
     */
    public static void updateAllWidgets(Context context, String title, String artist, String album, boolean isPlaying, String artworkUrl, double position, double duration) {
        // Update 4x1 widget
        Intent intent = new Intent(context, MusicWidgetProvider.class);
        intent.setAction(ACTION_UPDATE_WIDGET);
        intent.putExtra("title", title);
        intent.putExtra("artist", artist);
        intent.putExtra("album", album);
        intent.putExtra("isPlaying", isPlaying);
        intent.putExtra("artworkUrl", artworkUrl);
        intent.putExtra("position", position);
        intent.putExtra("duration", duration);
        context.sendBroadcast(intent);

        // Update 4x2 widget
        Intent intent4x2 = new Intent(context, MusicWidgetProvider4x2.class);
        intent4x2.setAction(ACTION_UPDATE_WIDGET);
        intent4x2.putExtra("title", title);
        intent4x2.putExtra("artist", artist);
        intent4x2.putExtra("album", album);
        intent4x2.putExtra("isPlaying", isPlaying);
        intent4x2.putExtra("artworkUrl", artworkUrl);
        intent4x2.putExtra("position", position);
        intent4x2.putExtra("duration", duration);
        context.sendBroadcast(intent4x2);
    }
}
