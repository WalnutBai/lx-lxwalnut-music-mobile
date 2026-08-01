package com.lxwalnut.music.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

/**
 * 小爱同步服务前台保活。
 * 小爱语音点歌依赖后台轮询（JS 侧每 3s 拉一次对话记录），但后台轮询耗电，
 * 容易被系统（尤其小米 MIUI/HyperOS 的电池策略）杀掉。
 * 这里把服务以「前台服务」形式运行，并在状态栏挂一个常驻、不可滑动清除的通知，
 * 把 App 进程优先级抬高，最大限度避免被后台回收。
 * 同时持有 PARTIAL_WAKE_LOCK：锁屏后 CPU 仍保持唤醒，保证 BackgroundTimer
 * 的 JS 定时器和 fetch 请求在后台照常执行（否则锁屏即进入深度睡眠，轮询/推送
 * 延迟数分钟甚至完全不执行 —— 这是 release 锁屏后不推送的根因）。
 */
public class XiaoAiForegroundService extends Service {
  private static final String CHANNEL_ID = "xiaoai_sync_channel";
  private static final int NOTIF_ID = 9012;

  private PowerManager.WakeLock wakeLock;

  @Override
  public void onCreate() {
    super.onCreate();
    // 必须在 startForegroundService 后 5s 内调用 startForeground，否则系统会崩溃。
    startForeground(NOTIF_ID, buildNotification());
    acquireWakeLock();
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
      .setOngoing(true)                    // 锁死：用户无法滑动清除
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setShowWhen(false)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .build();
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    // START_STICKY：服务被系统回收后尝试重启，配合常驻通知最大限度保活。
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
