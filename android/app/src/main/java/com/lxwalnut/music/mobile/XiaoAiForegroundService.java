package com.lxwalnut.music.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

public class XiaoAiForegroundService extends Service {
  private static final String CHANNEL_ID = "xiaoai_sync_channel";
  private static final int NOTIF_ID = 9012;

  private PowerManager.WakeLock wakeLock;

  @Override
  public void onCreate() {
    super.onCreate();
    startForegroundCompat();
    acquireWakeLock();
  }

  private void startForegroundCompat() {
    Notification notification = buildNotification();
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
    } else {
      startForeground(NOTIF_ID, notification);
    }
  }

  private void acquireWakeLock() {
    try {
      PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
      if (pm == null) return;
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "lxwalnut:XiaoAiFGS");
      wakeLock.setReferenceCounted(false);
      wakeLock.acquire();
    } catch (Exception e) {
      android.util.Log.e("XiaoAiFGS", "acquireWakeLock failed: " + e.getMessage());
    }
  }

  private void releaseWakeLock() {
    try {
      if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
    } catch (Exception e) {
      android.util.Log.e("XiaoAiFGS", "releaseWakeLock failed: " + e.getMessage());
    }
    wakeLock = null;
  }

  private Notification buildNotification() {
    Context ctx = getApplicationContext();
    String channelName = ctx.getString(R.string.xiaoai_service_channel_name);
    String channelDesc = ctx.getString(R.string.xiaoai_service_channel_desc);

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
      NotificationChannel channel = new NotificationChannel(
        CHANNEL_ID, channelName, NotificationManager.IMPORTANCE_LOW);
      channel.setDescription(channelDesc);
      channel.setShowBadge(false);
      if (nm != null) nm.createNotificationChannel(channel);
    }

    return new NotificationCompat.Builder(ctx, CHANNEL_ID)
      .setContentTitle(ctx.getString(R.string.xiaoai_service_title))
      .setContentText(ctx.getString(R.string.xiaoai_service_text))
      .setSmallIcon(R.drawable.ic_xiaoai_notification)
      .setOngoing(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setShowWhen(false)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .build();
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    return START_STICKY;
  }

  @Override
  public void onDestroy() {
    releaseWakeLock();
    stopForeground(true);
    super.onDestroy();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
