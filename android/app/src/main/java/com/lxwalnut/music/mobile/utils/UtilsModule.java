package com.lxwalnut.music.mobile.utils;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.pm.ActivityInfo;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Rect;
import android.net.Uri;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.app.UiModeManager;
import android.media.AudioManager;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import android.view.WindowManager;

import androidx.core.app.LocaleManagerCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import androidx.core.os.LocaleListCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.bridge.WritableNativeArray;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

import com.lxwalnut.music.mobile.XiaoAiForegroundService;

public class UtilsModule extends ReactContextBaseJavaModule {
  private static volatile boolean systemBarsHidden = false;

  public static void applySystemBarsHidden(Activity activity) {
    activity.runOnUiThread(() -> {
      Window window = activity.getWindow();
      View decorView = window.getDecorView();
      WindowCompat.setDecorFitsSystemWindows(window, false);
      WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
      controller.setSystemBarsBehavior(
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      );
      int systemBars = WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.navigationBars();
      if (systemBarsHidden) controller.hide(systemBars);
      else controller.show(systemBars);
      Log.i("UtilsModule", "applySystemBarsHidden hidden=" + systemBarsHidden);
    });
  }
  private final ReactApplicationContext reactContext;

  private int listenerCount = 0;

  UtilsEvent utilsEvent;

  UtilsModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
    utilsEvent = new UtilsEvent(reactContext);
    registerScreenBroadcastReceiver();
  }

  @Override
  public String getName() {
    return "UtilsModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
    if (listenerCount == 0) {
      // Set up any upstream listeners or background tasks as necessary
    }

    listenerCount += 1;
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    listenerCount -= count;
    if (listenerCount == 0) {
      // Remove upstream listeners, stop unnecessary background tasks
    }
  }

  private void registerScreenBroadcastReceiver() {
    final IntentFilter theFilter = new IntentFilter();
    /** System Defined Broadcast */
    theFilter.addAction(Intent.ACTION_SCREEN_ON);
    theFilter.addAction(Intent.ACTION_SCREEN_OFF);

    BroadcastReceiver screenOnOffReceiver = new BroadcastReceiver() {
      @Override
      public void onReceive(Context context, Intent intent) {
        String strAction = intent.getAction();

        WritableMap params = Arguments.createMap();

        switch (Objects.requireNonNull(strAction)) {
          case Intent.ACTION_SCREEN_OFF:

            params.putString("state", "OFF");
            utilsEvent.sendEvent(utilsEvent.SCREEN_STATE, params);
            break;
          case Intent.ACTION_SCREEN_ON:
            params.putString("state", "ON");
            utilsEvent.sendEvent(utilsEvent.SCREEN_STATE, params);
            break;
        }
      }
    };

    reactContext.registerReceiver(screenOnOffReceiver, theFilter);
  }

  @ReactMethod
  public void exitApp() {
    // https://github.com/wumke/react-native-exit-app/blob/master/android/src/main/java/com/github/wumke/RNExitApp/RNExitAppModule.java
    // android.os.Process.killProcess(android.os.Process.myPid());

    // https://stackoverflow.com/questions/6330200/how-to-quit-android-application-programmatically
    Activity currentActivity = reactContext.getCurrentActivity();
    Log.d("Utils", "Exit app...");
    if (currentActivity == null) {
      Log.d("Utils", "killProcess");
      android.os.Process.killProcess(android.os.Process.myPid());
    } else {
      currentActivity.finishAndRemoveTask();
      System.exit(0);
    }
  }

  @ReactMethod
  public void getSupportedAbis(Promise promise) {
    // https://github.com/react-native-device-info/react-native-device-info/blob/ff8f672cb08fa39a887567d6e23e2f08778e8340/android/src/main/java/com/learnium/RNDeviceInfo/RNDeviceModule.java#L877
    WritableArray array = new WritableNativeArray();
    for (String abi : Build.SUPPORTED_ABIS) {
      array.pushString(abi);
    }
    promise.resolve(array);
  }

  @ReactMethod
  public void installApk(String filePath, String fileProviderAuthority, Promise promise) {
    // https://github.com/mikehardy/react-native-update-apk/blob/master/android/src/main/java/net/mikehardy/rnupdateapk/RNUpdateAPK.java
    File file = new File(filePath);
    if (!file.exists()) {
      Log.e("Utils", "installApk: file doe snot exist '" + filePath + "'");
      // FIXME this should take a promise and fail it
      promise.reject("Utils", "installApk: file doe snot exist '" + filePath + "'");
      return;
    }

    if (Build.VERSION.SDK_INT >= 24) {
      // API24 and up has a package installer that can handle FileProvider content:// URIs
      Uri contentUri;
      try {
        contentUri = FileProvider.getUriForFile(getReactApplicationContext(), fileProviderAuthority, file);
      } catch (Exception e) {
        // FIXME should be a Promise.reject really
        Log.e("Utils", "installApk exception with authority name '" + fileProviderAuthority + "'", e);
        promise.reject("Utils", "installApk exception with authority name '" + fileProviderAuthority + "'");
        return;
        // throw e;
      }
      Intent installApp = new Intent(Intent.ACTION_INSTALL_PACKAGE);
      installApp.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      installApp.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      installApp.setData(contentUri);
      installApp.putExtra(Intent.EXTRA_INSTALLER_PACKAGE_NAME, reactContext.getApplicationInfo().packageName);
      reactContext.startActivity(installApp);
      promise.resolve(null);
    } else {
      // Old APIs do not handle content:// URIs, so use an old file:// style
      String cmd = "chmod 777 " + file;
      try {
        Runtime.getRuntime().exec(cmd);
      } catch (Exception e) {
        // e.printStackTrace();
        Log.e("Utils", "installApk exception : " + e.getMessage(), e);
        promise.reject("Utils", e.getMessage());
      }
      Intent intent = new Intent(Intent.ACTION_VIEW);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      intent.setDataAndType(Uri.parse("file://" + file), "application/vnd.android.package-archive");
      reactContext.startActivity(intent);
      promise.resolve(null);
    }
  }

  @ReactMethod
  public void screenkeepAwake() {
    // https://github.com/corbt/react-native-keep-awake/blob/master/android/src/main/java/com/corbt/keepawake/KCKeepAwake.java
    final Activity activity = getCurrentActivity();

    if (activity != null) {
      activity.runOnUiThread(() -> {
        activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      });
    }
  }

  @ReactMethod
  public void screenUnkeepAwake() {
    // https://github.com/corbt/react-native-keep-awake/blob/master/android/src/main/java/com/corbt/keepawake/KCKeepAwake.java
    final Activity activity = getCurrentActivity();

    if (activity != null) {
      activity.runOnUiThread(() -> {
        activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      });
    }
  }

  /**
   Gets the device's WiFi interface IP address
   @return device's WiFi IP if connected to WiFi, else '0.0.0.0'
   */
  @ReactMethod
  public void getWIFIIPV4Address(final Promise promise) throws Exception {
    // https://github.com/pusherman/react-native-network-info/blob/master/android/src/main/java/com/pusherman/networkinfo/RNNetworkInfo.java
    WifiManager wifi = (WifiManager) reactContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    new Thread(new Runnable() {
      public void run() {
        try {
          WifiInfo info = wifi.getConnectionInfo();
          int ipAddress = info.getIpAddress();
          @SuppressLint("DefaultLocale") String stringip = String.format("%d.%d.%d.%d", (ipAddress & 0xff), (ipAddress >> 8 & 0xff),
            (ipAddress >> 16 & 0xff), (ipAddress >> 24 & 0xff));
          promise.resolve(stringip);
        }catch (Exception e) {
          promise.resolve(null);
        }
      }
    }).start();
  }

  // https://stackoverflow.com/a/26117646
  @ReactMethod
  public void getDeviceName(final Promise promise) {
    String manufacturer = Build.MANUFACTURER;
    String model = Build.MODEL;
    if (model.startsWith(manufacturer)) {
      promise.resolve(capitalize(model));
    } else {
      promise.resolve(capitalize(manufacturer) + " " + model);
    }
  }
  private String capitalize(String s) {
    if (s == null || s.length() == 0) {
      return "";
    }
    char first = s.charAt(0);
    if (Character.isUpperCase(first)) {
      return s;
    } else {
      return Character.toUpperCase(first) + s.substring(1);
    }
  }

  // ===================== 本地音频代理（小爱音箱中转 QQ 等防盗链直链） =====================
  // 音箱的 player_play_url 只能让音箱自己去拉 URL；QQ 音乐直链做了 vkey/IP 绑定，音箱拉不动。
  // 手机起一个本地 HTTP server，收到音箱的 GET /proxy?url=<encoded> 后，用本机网络把真实直链
  // 流式拉取并转发给音箱，绕过 QQ 的防盗链绑定。仅 Android 实现（iOS 端待补）。
  private ServerSocket proxyServerSocket = null;
  private volatile boolean proxyRunning = false;
  private final Object proxyLock = new Object();
  private volatile boolean proxyStarting = false;

  @ReactMethod
  public void startProxyServer(final int port, final Promise promise) {
    synchronized (proxyLock) {
      // 已运行 -> 直接返回端口（幂等）
      if (proxyRunning && proxyServerSocket != null && !proxyServerSocket.isClosed()) {
        promise.resolve(proxyServerSocket.getLocalPort());
        return;
      }
      // 其他调用正在启动中 -> 等待其完成后再判活，避免并发重复 bind 导致 EADDRINUSE
      while (proxyStarting) {
        try { proxyLock.wait(); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
      }
      // 等待结束后可能已被别的调用启动成功
      if (proxyRunning && proxyServerSocket != null && !proxyServerSocket.isClosed()) {
        promise.resolve(proxyServerSocket.getLocalPort());
        return;
      }
      proxyStarting = true;
    }
    new Thread(new Runnable() {
      public void run() {
        try {
          final ServerSocket ss = new ServerSocket();
          ss.setReuseAddress(true);
          ss.bind(new InetSocketAddress(port));
          synchronized (proxyLock) {
            proxyServerSocket = ss;
            proxyRunning = true;
            proxyStarting = false;
            proxyLock.notifyAll();
          }
          promise.resolve(ss.getLocalPort());
          Log.i("UtilsModule", "proxy server started on port " + ss.getLocalPort());
          while (proxyRunning && !ss.isClosed()) {
            try {
              final Socket client = ss.accept();
              new Thread(new Runnable() {
                public void run() {
                  handleProxyRequest(client);
                }
              }).start();
            } catch (java.io.IOException acceptEx) {
              if (proxyRunning) Log.e("UtilsModule", "proxy accept error: " + acceptEx.getMessage());
              break;
            }
          }
        } catch (final Exception e) {
          synchronized (proxyLock) {
            proxyRunning = false;
            proxyServerSocket = null;
            proxyStarting = false;
            proxyLock.notifyAll();
          }
          promise.reject("PROXY_START_FAILED", e.getMessage());
        }
      }
    }).start();
  }

  // QQ 常把 flac 标成 audio/x-ogg，音箱会拒绝；按真实扩展名还原正确的 Content-Type。
  private String fixContentType(String url, String upstream) {
    String path = url;
    int q = url.indexOf('?');
    if (q >= 0) path = url.substring(0, q);
    int dot = path.lastIndexOf('.');
    String ext = dot >= 0 ? path.substring(dot).toLowerCase() : "";
    switch (ext) {
      case ".flac": return "audio/flac";
      case ".m4a":  return "audio/mp4";
      case ".mp3":  return "audio/mpeg";
      case ".wav":  return "audio/wav";
      case ".aac":  return "audio/aac";
      case ".ogg":  return "audio/ogg";
      default:
        if (upstream != null && !upstream.isEmpty() && !upstream.equals("application/octet-stream")) return upstream;
        return "audio/mpeg";
    }
  }

  private void handleProxyRequest(Socket client) {
    try {
      BufferedReader reader = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
      String firstLine = reader.readLine();
      if (firstLine == null) { client.close(); return; }
      String[] parts = firstLine.split(" ");
      String path = parts.length > 1 ? parts[1] : "/";
      String range = null;
      // 读取请求头，捕获音箱发来的 Range（流式/拖动进度）
      String headerLine;
      while ((headerLine = reader.readLine()) != null && !headerLine.isEmpty()) {
        int c = headerLine.indexOf(':');
        if (c > 0 && headerLine.substring(0, c).trim().toLowerCase().equals("range")) {
          range = headerLine.substring(c + 1).trim();
        }
      }
      String decodedUrl = null;
      int q = path.indexOf('?');
      if (q >= 0) {
        String query = path.substring(q + 1);
        for (String kv : query.split("&")) {
          int eq = kv.indexOf('=');
          if (eq > 0 && kv.substring(0, eq).equals("url")) {
            decodedUrl = URLDecoder.decode(kv.substring(eq + 1), "UTF-8");
            break;
          }
        }
      }
      OutputStream out = client.getOutputStream();
      // 健康检查端点：供 JS 侧探测代理是否存活（端口被占用时据此判断是否可复用）。
      if (path.equals("/__health")) {
        writeProxyResponseHead(out, 200, "text/plain", 2, null);
        out.write("ok".getBytes(StandardCharsets.UTF_8));
        out.flush();
        client.close();
        return;
      }
      if (decodedUrl == null || decodedUrl.isEmpty()) {
        writeProxyResponseHead(out, 400, "text/plain", -1, null);
        out.write("missing url".getBytes(StandardCharsets.UTF_8));
        out.flush();
        client.close();
        return;
      }
      Log.i("UtilsModule", "proxy request: " + decodedUrl + " range=" + range);
      HttpURLConnection conn = (HttpURLConnection) new URL(decodedUrl).openConnection();
      conn.setInstanceFollowRedirects(true);
      conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36");
      if (range != null && !range.isEmpty()) conn.setRequestProperty("Range", range);
      int code = conn.getResponseCode();
      if (code >= 400) {
        writeProxyResponseHead(out, 502, "text/plain", -1, null);
        out.write(("upstream " + code).getBytes(StandardCharsets.UTF_8));
        out.flush();
        client.close();
        conn.disconnect();
        return;
      }
      String contentType = fixContentType(decodedUrl, conn.getContentType());
      long contentLength = conn.getContentLengthLong();
      String contentRange = conn.getHeaderField("Content-Range");
      InputStream in = conn.getInputStream();
      writeProxyResponseHead(out, code, contentType, contentLength, contentRange);
      byte[] buf = new byte[8192];
      int n;
      long total = 0;
      while ((n = in.read(buf)) > 0) {
        out.write(buf, 0, n);
        total += n;
      }
      in.close();
      conn.disconnect();
      out.flush();
      client.close();
      Log.i("UtilsModule", "proxy done code=" + code + " bytes=" + total + " url=" + decodedUrl);
    } catch (Exception e) {
      Log.e("UtilsModule", "proxy handle error: " + e.getMessage());
      try { client.close(); } catch (Exception ignore) {}
    }
  }

  private void writeProxyResponseHead(OutputStream out, int code, String contentType, long contentLength, String contentRange) throws java.io.IOException {
    StringBuilder sb = new StringBuilder();
    sb.append("HTTP/1.0 ").append(code).append(code == 206 ? " Partial Content" : " OK").append("\r\n");
    sb.append("Content-Type: ").append(contentType).append("\r\n");
    if (contentLength >= 0) sb.append("Content-Length: ").append(contentLength).append("\r\n");
    if (contentRange != null && !contentRange.isEmpty()) sb.append("Content-Range: ").append(contentRange).append("\r\n");
    sb.append("Accept-Ranges: bytes\r\n");
    sb.append("Connection: close\r\n");
    sb.append("\r\n");
    out.write(sb.toString().getBytes(StandardCharsets.UTF_8));
  }

  @ReactMethod
  public void stopProxyServer(final Promise promise) {
    proxyRunning = false;
    try {
      if (proxyServerSocket != null) proxyServerSocket.close();
    } catch (Exception ignore) {}
    proxyServerSocket = null;
    promise.resolve(null);
  }

  // 小爱同步服务前台保活：启动一个常驻通知的前台服务，把 App 锁死在状态栏，避免被系统后台杀掉。
  @ReactMethod
  public void startXiaoAiService() {
    try {
      Intent intent = new Intent(getReactApplicationContext(), XiaoAiForegroundService.class);
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        getReactApplicationContext().startForegroundService(intent);
      } else {
        getReactApplicationContext().startService(intent);
      }
    } catch (Exception e) {
      Log.e("UtilsModule", "startXiaoAiService failed: " + e.getMessage());
    }
  }

  @ReactMethod
  public void stopXiaoAiService() {
    try {
      Intent intent = new Intent(getReactApplicationContext(), XiaoAiForegroundService.class);
      getReactApplicationContext().stopService(intent);
    } catch (Exception e) {
      Log.e("UtilsModule", "stopXiaoAiService failed: " + e.getMessage());
    }
  }

  // 后台轮询/自动连播共用 PARTIAL_WAKE_LOCK：锁屏后保持 CPU 唤醒，保证 BackgroundTimer
  // 定时器与 fetch 请求在后台照常执行（与前台保活服务的 wakelock 相互独立）。
  // 采用引用计数（newWakeLock 默认 referenceCounted）：acquire +1 / release -1，
  // 归零才真正释放，允许多个使用者（轮询 + 自动连播）各自持有一份而互不干扰。
  private static PowerManager.WakeLock backgroundWakeLock;

  private static void acquireBackgroundWakeLock(Context context) {
    try {
      PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
      if (pm == null) return;
      if (backgroundWakeLock == null) {
        backgroundWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "lxwalnut:XiaoAiBg");
      }
      backgroundWakeLock.acquire();
    } catch (Exception e) {
      Log.e("UtilsModule", "acquireBackgroundWakeLock failed: " + e.getMessage());
    }
  }

  private static void releaseBackgroundWakeLock() {
    try {
      if (backgroundWakeLock != null) {
        backgroundWakeLock.release();
        if (!backgroundWakeLock.isHeld()) backgroundWakeLock = null;
      }
    } catch (Exception e) {
      Log.e("UtilsModule", "releaseBackgroundWakeLock failed: " + e.getMessage());
    }
  }

  @ReactMethod
  public void acquireXiaoaiWakelock() {
    acquireBackgroundWakeLock(getReactApplicationContext());
  }

  @ReactMethod
  public void releaseXiaoaiWakelock() {
    releaseBackgroundWakeLock();
  }

  // https://stackoverflow.com/a/57769424
  @ReactMethod
  public void isNotificationsEnabled(final Promise promise) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      NotificationManager manager = (NotificationManager) reactContext.getSystemService(Context.NOTIFICATION_SERVICE);
      if (!manager.areNotificationsEnabled()) {
        promise.resolve(false);
        return;
      }
      List<NotificationChannel> channels = manager.getNotificationChannels();
      for (NotificationChannel channel : channels) {
        if (channel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
          promise.resolve(false);
          return;
        }
      }
      promise.resolve(true);
    } else {
      promise.resolve(NotificationManagerCompat.from(reactContext).areNotificationsEnabled());
    }
  }

  // https://blog.51cto.com/u_15298568/3121162
  @ReactMethod
  public void openNotificationPermissionActivity(Promise promise) {
    Intent intent = new Intent();
    String packageName = reactContext.getApplicationContext().getPackageName();

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) { // 8.0及以上
      intent.setAction("android.settings.APP_NOTIFICATION_SETTINGS");
      intent.putExtra("android.provider.extra.APP_PACKAGE", packageName);
    } else { // android 5.0-7.0
      intent.setAction("android.settings.APP_NOTIFICATION_SETTINGS");
      intent.putExtra("app_package", packageName);
      intent.putExtra("app_uid", reactContext.getApplicationContext().getApplicationInfo().uid);
    }
    intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    try {
      reactContext.startActivity(intent);
      promise.resolve(true);
    } catch (Exception ignore) {
      promise.resolve(false);
    }
  }

  @ReactMethod
  public void openAppUninstallActivity(Promise promise) {
    try {
      String packageName = reactContext.getApplicationContext().getPackageName();
      Intent intent = new Intent(Intent.ACTION_UNINSTALL_PACKAGE);
      intent.setData(Uri.parse("package:" + packageName));
      intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      reactContext.startActivity(intent);
      promise.resolve(true);
    } catch (Exception e) {
      Log.e("UtilsModule", "openAppUninstallActivity failed: " + e.getMessage());
      promise.resolve(false);
    }
  }

  @ReactMethod
  public void shareText(String shareTitle, String title, String text) {
    Intent shareIntent = new Intent(Intent.ACTION_SEND);
    shareIntent.setType("text/plain");
    shareIntent.putExtra(Intent.EXTRA_TEXT,text);
    shareIntent.putExtra(Intent.EXTRA_SUBJECT, title);
    Objects.requireNonNull(reactContext.getCurrentActivity()).startActivity(Intent.createChooser(shareIntent, shareTitle));
  }

  // https://stackoverflow.com/questions/73463341/in-per-app-language-how-to-get-app-locale-in-api-33-if-system-locale-is-diffe
  @ReactMethod
  public void getSystemLocales(Promise promise) {
    Locale locale = null;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      LocaleListCompat list = LocaleManagerCompat.getSystemLocales(reactContext);
      if (list.size() > 0) {
        locale = list.get(0);

      } else promise.resolve(null);
    } else {
      locale = Locale.getDefault();
    }
    if (locale == null) {
      promise.resolve("");
    } else {
      promise.resolve(locale.toString());
    }
  }

  // https://github.com/Anthonyzou/react-native-full-screen/blob/master/android/src/main/java/com/rn/full/screen/FullScreen.java
  //  @ReactMethod
  //  public void onFullScreen() {
  //    UiThreadUtil.runOnUiThread(() -> {
  //      Activity currentActivity = reactContext.getCurrentActivity();
  //      if (currentActivity == null) return;
  //      currentActivity.getWindow().getDecorView().setSystemUiVisibility(
  //        View.SYSTEM_UI_FLAG_LAYOUT_STABLE
  //          | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
  //          | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
  //          | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION // hide nav bar
  //          | View.SYSTEM_UI_FLAG_FULLSCREEN // hide status bar
  //          | View.SYSTEM_UI_FLAG_IMMERSIVE
  //      );
  //    });
  //  }
  //  @ReactMethod
  //  public void offFullScreen() {
  //    UiThreadUtil.runOnUiThread(() -> {
  //      Activity currentActivity = reactContext.getCurrentActivity();
  //      if (currentActivity == null) return;
  //      currentActivity.getWindow().getDecorView().setSystemUiVisibility(
  //        View.SYSTEM_UI_FLAG_LAYOUT_STABLE
  //          | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
  //          | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
  //      );
  //    });
  //  }

  @ReactMethod
  public void getWindowSize(Promise promise) {
    WritableMap params = Arguments.createMap();

    Activity currentActivity = reactContext.getCurrentActivity();
    if (currentActivity == null) {
      params.putInt("width", 0);
      params.putInt("height", 0);
      promise.resolve(params);
      return;
    }
    // 获取当前应用可用区域大小
    Window window = currentActivity.getWindow();
    Rect rect = new Rect();
    window.getDecorView().getWindowVisibleDisplayFrame(rect);
    // View decorView = window.getDecorView();
    // int width = decorView.getMeasuredWidth();
    // int height = decorView.getMeasuredHeight();
    params.putInt("width", rect.width());
    params.putInt("height", rect.height());
    promise.resolve(params);
  }

  @ReactMethod
  public void getCutoutLeftPx(Promise promise) {
    try {
      Activity currentActivity = reactContext.getCurrentActivity();
      if (currentActivity == null) {
        promise.resolve(0);
        return;
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        android.view.WindowInsets insets = currentActivity.getWindow().getDecorView().getRootWindowInsets();
        if (insets != null) {
          android.view.DisplayCutout cutout = insets.getDisplayCutout();
          if (cutout != null) {
            promise.resolve(cutout.getSafeInsetLeft());
            return;
          }
        }
      }
      promise.resolve(0);
    } catch (Exception e) {
      promise.resolve(0);
    }
  }

  @ReactMethod
  public void isIgnoringBatteryOptimization(Promise promise) {
    promise.resolve(BatteryOptimizationUtil.isIgnoringBatteryOptimization(reactContext.getApplicationContext(), reactContext.getPackageName()));
  }

  @ReactMethod
  public void requestIgnoreBatteryOptimization(Promise promise) {
    promise.resolve(BatteryOptimizationUtil.requestIgnoreBatteryOptimization(reactContext.getApplicationContext(), reactContext.getPackageName()));
  }

  @ReactMethod
  public void getUiMode(Promise promise) {
    UiModeManager uiModeManager = (UiModeManager) reactContext.getSystemService(Context.UI_MODE_SERVICE);
    if (uiModeManager != null) {
      promise.resolve(uiModeManager.getCurrentModeType());
    } else {
      promise.resolve(1); // Configuration.UI_MODE_TYPE_NORMAL
    }
  }

  @ReactMethod
  public void adjustSystemMediaVolume(String direction, Promise promise) {
    AudioManager audioManager = (AudioManager) reactContext.getSystemService(Context.AUDIO_SERVICE);
    if (audioManager == null) {
      promise.reject("Utils", "AudioManager unavailable");
      return;
    }

    int adjustDirection;
    switch (direction) {
      case "up":
        adjustDirection = AudioManager.ADJUST_RAISE;
        break;
      case "down":
        adjustDirection = AudioManager.ADJUST_LOWER;
        break;
      default:
        promise.reject("Utils", "Invalid media volume direction: " + direction);
        return;
    }

    audioManager.adjustStreamVolume(
      AudioManager.STREAM_MUSIC,
      adjustDirection,
      AudioManager.FLAG_SHOW_UI
    );
    promise.resolve(null);
  }

  @ReactMethod
  public void setSystemBarsHidden(boolean hidden) {
    systemBarsHidden = hidden;
    Activity currentActivity = reactContext.getCurrentActivity();
    if (currentActivity == null) return;
    applySystemBarsHidden(currentActivity);
  }
  @ReactMethod
  public void setScreenOrientation(String orientation) {
    Activity currentActivity = reactContext.getCurrentActivity();
    if (currentActivity == null) return;

    currentActivity.runOnUiThread(() -> {
      switch (orientation) {
        case "landscape":
          currentActivity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
          break;
        case "portrait":
          currentActivity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
          break;
        case "auto":
          currentActivity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
          break;
      }
    });
  }
}

