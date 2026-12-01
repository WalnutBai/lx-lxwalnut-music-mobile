package com.lxwalnut.music.mobile.widget;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

import com.guichaguri.trackplayer.service.MusicService;

public final class WidgetPlaybackReceiver extends BroadcastReceiver {
    static PendingIntent pendingIntent(Context context, String command) {
        Intent intent = new Intent(context, WidgetPlaybackReceiver.class)
                .putExtra(MusicService.COMMAND_EXTRA, command);
        return PendingIntent.getBroadcast(context, command.hashCode(), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        Intent control = new Intent(context, MusicService.class)
                .setAction(MusicService.CONTROL_INTENT)
                .putExtra(MusicService.COMMAND_EXTRA, intent.getStringExtra(MusicService.COMMAND_EXTRA));
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(control);
            } else {
                context.startService(control);
            }
        } catch (RuntimeException e) {
            Log.w("MusicWidget", "Widget playback service start rejected", e);
            updateStoppedWidget(context, MusicWidgetProvider.class);
            updateStoppedWidget(context, MusicWidgetProvider4x2.class);
        }
    }

    private static void updateStoppedWidget(Context context, Class<?> provider) {
        context.sendBroadcast(new Intent(context, provider)
                .setAction(MusicWidgetProvider.ACTION_UPDATE_WIDGET)
                .putExtra("isPlaying", false));
    }
}
