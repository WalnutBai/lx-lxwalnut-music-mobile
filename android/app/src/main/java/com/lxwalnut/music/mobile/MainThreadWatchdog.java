package com.lxwalnut.music.mobile;

import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

/**
 * Main thread stall watchdog.
 *
 * A background thread periodically posts a marker runnable to the main thread and measures
 * the ack round-trip. A healthy main thread acks within one interval; when the ack lag
 * exceeds the threshold the main thread is provably stalled, and its full stack is dumped
 * to logcat so the exact blocking frame is captured at freeze time.
 *
 * Rationale: JS-side heartbeats (JANK monitor) cannot distinguish "JS thread blocked" from
 * "UI/Choreographer thread blocked". Observed freezes of 8-10s during URL fetching starved
 * all three JS heartbeats, which is compatible with both. This watchdog observes the main
 * thread directly from outside the process runtime.
 *
 * Silent when healthy. Reports are throttled to one per cooldown window so a long freeze
 * yields multiple stack samples showing how the stall evolves.
 */
public final class MainThreadWatchdog {
  private static final long CHECK_INTERVAL_MS = 250;
  private static final long STALL_THRESHOLD_MS = 2000;
  private static final long REPORT_COOLDOWN_MS = 2000;
  private static final int STACK_LIMIT = 80;
  private static final int BLOCKED_STACK_LIMIT = 24;

  private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

  private static final Runnable MARKER =
      new Runnable() {
        @Override
        public void run() {
          lastAckUptimeMs = SystemClock.uptimeMillis();
        }
      };

  private static volatile long lastAckUptimeMs;
  private static long lastReportUptimeMs;

  private MainThreadWatchdog() {}

  public static void start() {
    lastAckUptimeMs = SystemClock.uptimeMillis();
    final HandlerThread watcher = new HandlerThread("MainThreadWatchdog");
    watcher.start();
    final Handler watchHandler = new Handler(watcher.getLooper());
    watchHandler.postDelayed(
        new Runnable() {
          @Override
          public void run() {
            check();
            watchHandler.postDelayed(this, CHECK_INTERVAL_MS);
          }
        },
        CHECK_INTERVAL_MS);
  }

  private static void check() {
    // Post first, then measure: if the main thread is healthy the marker posted now will
    // ack before the next check, keeping lag near one interval.
    MAIN_HANDLER.post(MARKER);
    final long now = SystemClock.uptimeMillis();
    final long lag = now - lastAckUptimeMs;
    if (lag < STALL_THRESHOLD_MS) return;
    if (now - lastReportUptimeMs < REPORT_COOLDOWN_MS) return;
    lastReportUptimeMs = now;
    dumpMainThread(lag);
  }

  private static void dumpMainThread(long lagMs) {
    final Thread mainThread = Looper.getMainLooper().getThread();
    final StringBuilder sb = new StringBuilder(2048);
    sb.append("main thread stalled ~")
        .append(lagMs)
        .append("ms state=")
        .append(mainThread.getState())
        .append('\n');
    final StackTraceElement[] frames = mainThread.getStackTrace();
    final int limit = Math.min(frames.length, STACK_LIMIT);
    for (int i = 0; i < limit; i++) {
      sb.append("    at ").append(frames[i]).append('\n');
    }
    if (frames.length > limit) {
      sb.append("    ... ").append(frames.length - limit).append(" more frames");
    }
    Log.e("MainThreadWatchdog", sb.toString());
    dumpBlockedThreads();
  }

  /**
   * Threads blocked on monitors: when the main thread waits on a lock, the holder usually
   * appears here and explains the stall. Waiting-on-future stalls show the main thread
   * itself parked, which the main dump already reveals.
   */
  private static void dumpBlockedThreads() {
    for (final Thread t : Thread.getAllStackTraces().keySet()) {
      if (t.getState() != Thread.State.BLOCKED) continue;
      final StackTraceElement[] frames = t.getStackTrace();
      if (frames.length == 0) continue;
      final StringBuilder sb = new StringBuilder(512);
      sb.append("blocked thread name=").append(t.getName()).append('\n');
      final int limit = Math.min(frames.length, BLOCKED_STACK_LIMIT);
      for (int i = 0; i < limit; i++) {
        sb.append("    at ").append(frames[i]).append('\n');
      }
      Log.e("MainThreadWatchdog", sb.toString());
    }
  }
}
