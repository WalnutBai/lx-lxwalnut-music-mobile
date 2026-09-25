package com.lxwalnut.music.mobile.jankprofiler;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;

/**
 * JS 线程卡死取证：Hermes 采样剖析器的 Java 桥。
 * start/stop 幂等：未 start 时 stop 返回 null；重复 start 不重复开启。
 * stop 把 .cpuprofile dump 到 cacheDir 再读回内容返回给 JS。
 */
public class JankProfilerModule extends ReactContextBaseJavaModule {

  private static final String TRACE_FILE = "jank_capture.cpuprofile";

  private volatile boolean sampling = false;
  private volatile boolean loaded = false;

  public JankProfilerModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "JankProfiler";
  }

  private synchronized boolean ensureLoaded() {
    if (loaded) return true;
    try {
      System.loadLibrary("jankprofiler");
      loaded = true;
    } catch (Throwable ignored) {
      loaded = false;
    }
    return loaded;
  }

  @ReactMethod
  public void start(Promise promise) {
    try {
      if (!ensureLoaded()) {
        promise.resolve(false);
        return;
      }
      if (!sampling) {
        nativeStartSamplingProfiler();
        sampling = true;
      }
      promise.resolve(true);
    } catch (Throwable t) {
      sampling = false;
      promise.reject("JANK_PROFILER_START_FAILED", t);
    }
  }

  @ReactMethod
  public void stop(Promise promise) {
    try {
      if (!sampling) {
        promise.resolve(null);
        return;
      }
      sampling = false;
      File out = new File(getReactApplicationContext().getCacheDir(), TRACE_FILE);
      nativeStopSamplingProfiler(out.getAbsolutePath());
      if (!out.exists() || out.length() == 0) {
        promise.resolve(null);
        return;
      }
      promise.resolve(readFileText(out));
    } catch (Throwable t) {
      sampling = false;
      promise.reject("JANK_PROFILER_STOP_FAILED", t);
    }
  }

  private static String readFileText(File file) throws Exception {
    FileInputStream fis = new FileInputStream(file);
    try {
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      byte[] buf = new byte[8192];
      int n;
      while ((n = fis.read(buf)) != -1) {
        bos.write(buf, 0, n);
      }
      return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    } finally {
      fis.close();
    }
  }

  private static native void nativeStartSamplingProfiler();

  private static native void nativeStopSamplingProfiler(String path);
}
