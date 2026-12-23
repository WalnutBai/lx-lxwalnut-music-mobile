package com.lxwalnut.music.mobile.utils;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Rect;
import android.hardware.usb.UsbAccessory;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.app.UiModeManager;
import android.media.AudioManager;

import android.os.Build;
import android.os.PowerManager;
import android.util.Log;
import android.view.Display;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.Window;
import androidx.core.view.ViewCompat;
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
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.bridge.WritableNativeArray;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.IOException;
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
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Set;
import java.util.Objects;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

import com.lxwalnut.music.mobile.XiaoAiForegroundService;

public class UtilsModule extends ReactContextBaseJavaModule {
  private static final OkHttpClient manualProfileClient = new OkHttpClient.Builder()
      .cookieJar(CookieJar.NO_COOKIES)
      .followRedirects(false)
      .followSslRedirects(false)
      .retryOnConnectionFailure(false)
      .callTimeout(15, TimeUnit.SECONDS)
      .build();

  @ReactMethod
  public void verifyManualCookieRequest(String url, String method, ReadableMap headers, String body, Promise promise) {
    HttpUrl target = HttpUrl.parse(url);
    if (target == null || !target.isHttps() || target.port() != 443
        || !target.username().isEmpty() || !target.password().isEmpty()) {
      promise.reject("PROFILE_REQUEST_FAILED", "Account profile request failed");
      return;
    }
    String endpoint = target.host() + target.encodedPath();
    boolean allowed = (method.equals("POST") && (endpoint.equals("u.y.qq.com/cgi-bin/musicu.fcg")
        || endpoint.equals("music.163.com/weapi/nuser/account/get")))
        || (method.equals("GET") && endpoint.equals("c.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg"));
    if (!allowed) {
      promise.reject("PROFILE_REQUEST_FAILED", "Account profile request failed");
      return;
    }
    try {
      Request.Builder request = new Request.Builder().url(target);
      ReadableMapKeySetIterator keys = headers.keySetIterator();
      while (keys.hasNextKey()) {
        String key = keys.nextKey();
        switch (key.toLowerCase(Locale.ROOT)) {
          case "cookie":
          case "origin":
          case "referer":
          case "user-agent":
          case "accept":
          case "content-type":
            request.header(key, headers.getString(key));
            break;
        }
      }
      if (method.equals("POST")) request.post(RequestBody.create(null, body));
      manualProfileClient.newCall(request.build()).enqueue(new Callback() {
        @Override
        public void onFailure(Call call, IOException error) {
          promise.reject("PROFILE_REQUEST_FAILED", "Account profile request failed");
        }

        @Override
        public void onResponse(Call call, Response response) {
          try (Response closeable = response) {
            int limit = 256 * 1024;
            byte[] bytes = response.peekBody(limit + 1).bytes();
            if (bytes.length > limit) throw new IOException();
            WritableMap result = Arguments.createMap();
            result.putInt("statusCode", response.code());
            result.putString("text", new String(bytes, StandardCharsets.UTF_8));
            promise.resolve(result);
          } catch (IOException error) {
            promise.reject("PROFILE_REQUEST_FAILED", "Account profile request failed");
          }
        }
      });
    } catch (RuntimeException error) {
      // Header errors may contain credential values.
      promise.reject("PROFILE_REQUEST_FAILED", "Account profile request failed");
    }
  }


  private static volatile boolean navigationBarHidden = false;
  private static volatile boolean statusBarHidden = false;
  private static volatile int lastReportedBottomInsetPx = -1;
  private static volatile UtilsModule instance;

  private static final String INSET_PREF_NAME = "lx_bottom_inset_cache";
  private static final String INSET_PREF_KEY = "last_inset_px";
  private static volatile int cachedBottomInsetPx = -1;


  // 「沉浸式全屏」开关持久化：MainActivity.onCreate 早于 React Native，必须走 SP
  private static final String PREF_SYSTEM_BARS = "lx_system_bars";
  private static final String PREF_IMMERSIVE_FULLSCREEN = "immersive_fullscreen";
  private static volatile boolean immersiveFullscreen = true;

  public static boolean isImmersiveFullscreen(Context context) {
    try {
      return context.getSharedPreferences(PREF_SYSTEM_BARS, Context.MODE_PRIVATE)
        .getBoolean(PREF_IMMERSIVE_FULLSCREEN, true);
    } catch (Throwable ignored) {
      return true;
    }
  }


  // 投屏/车机显示环境动态监听：UiMode 变化 + 外屏 add/remove/change。
  // 用于支持“App 前台时连接/断开车机”自动进入/退出车机模式，而非仅冷启动检测。
  private static final String TAG_CAR_MODE = "CarModeCast";
  private BroadcastReceiver displayConfigReceiver;
  private DisplayManager.DisplayListener displayListener;
  private android.hardware.display.DisplayManager displayManager;

  // USB 投屏连接状态持久化：车机桌面点击图标拉起 APP 时，USB 插入广播往往
  // 早已发生（APP 尚未启动/未注册接收器），getDeviceList()/充电状态在 MTP
  // 投屏模式下也可能读空。用广播把「连着车机」这个事实写入 SharedPreferences，
  // 查询环境时直接读回，给 JS 一个稳定的进入判据。拔线/EXIT_CAR_MODE 时清除。
  private static final String CAR_USB_PREF = "lx_car_usb_state";
  private static final String CAR_USB_CONNECTED_KEY = "usb_connected";
  private static final String CAR_USB_UPDATED_AT_KEY = "usb_updated_at";
  /** 超过此时长（毫秒）未更新的连接记录视为过期，避免拔线漏广播导致误判。 */
  private static final long CAR_USB_STALE_MS = 12L * 60L * 60L * 1000L;


  private static int readCachedBottomInsetPx(Context context) {
    if (cachedBottomInsetPx >= 0) return cachedBottomInsetPx;
    try {
      SharedPreferences sp = context.getSharedPreferences(INSET_PREF_NAME, Context.MODE_PRIVATE);
      cachedBottomInsetPx = sp.getInt(INSET_PREF_KEY, 0);
    } catch (Throwable ignored) {
      cachedBottomInsetPx = 0;
    }
    return cachedBottomInsetPx;
  }

  private static void saveCachedBottomInsetPx(Context context, int px) {
    if (px <= 0) return;
    int current = Math.max(readCachedBottomInsetPx(context), 0);
    if (px <= current) return;
    cachedBottomInsetPx = px;
    try {
      SharedPreferences sp = context.getSharedPreferences(INSET_PREF_NAME, Context.MODE_PRIVATE);
      sp.edit().putInt(INSET_PREF_KEY, px).apply();
    } catch (Throwable ignored) {
    }
  }

  private static int getFallbackInsetPx(Activity activity) {
    try {
      return Math.round(android.util.TypedValue.applyDimension(
        android.util.TypedValue.COMPLEX_UNIT_DIP, 16f, activity.getResources().getDisplayMetrics()));
    } catch (Throwable ignored) {
      return 0;
    }
  }

  private static int getNavigationBarHeightFromResources(Activity activity) {
    try {
      android.content.res.Resources res = activity.getResources();
      int id = res.getIdentifier("navigation_bar_height", "dimen", "android");
      if (id > 0) return res.getDimensionPixelSize(id);
    } catch (Throwable ignored) {
    }
    return 0;
  }

  private static int measureBottomInsetPx(Activity activity) {
    int inset = 0;
    View decorView = activity.getWindow().getDecorView();
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      android.view.WindowInsets windowInsets = decorView.getRootWindowInsets();
      if (windowInsets != null) {
        int navTypes = android.view.WindowInsets.Type.navigationBars()
          | android.view.WindowInsets.Type.tappableElement();
        inset = Math.max(windowInsets.getInsetsIgnoringVisibility(navTypes).bottom, 0);
      }
    } else {
      WindowInsetsCompat compat = ViewCompat.getRootWindowInsets(decorView);
      if (compat != null) {
        int navTypes = WindowInsetsCompat.Type.navigationBars()
          | WindowInsetsCompat.Type.tappableElement();
        inset = Math.max(compat.getInsetsIgnoringVisibility(navTypes).bottom, 0);
      }
    }
    return Math.max(inset, Math.max(getNavigationBarHeightFromResources(activity), 0));
  }

  private static int resolveBottomInsetPx(Activity activity) {
    try {
      int measured = measureBottomInsetPx(activity);
      if (measured > 0) {
        saveCachedBottomInsetPx(activity, measured);
        return measured;
      }
      int saved = Math.max(readCachedBottomInsetPx(activity), 0);
      return saved > 0 ? saved : getFallbackInsetPx(activity);
    } catch (Throwable ignored) {
      return 0;
    }
  }

  private static void notifyBottomInsetChanged(Activity activity) {
    UtilsModule self = instance;
    if (self == null || activity == null) return;
    try {
      int px = resolveBottomInsetPx(activity);
      if (px == lastReportedBottomInsetPx) return;
      lastReportedBottomInsetPx = px;
      self.utilsEvent.sendBottomInset(px);
    } catch (Throwable ignored) {
    }
  }

  public static void applySystemBarsHidden(Activity activity) {
    activity.runOnUiThread(() -> {
      applyToWindow(activity.getWindow(), activity);

      try {
        java.lang.reflect.Field globalField =
            activity.getWindowManager().getClass().getDeclaredField("mGlobal");
        globalField.setAccessible(true);
        Object wmGlobal = globalField.get(activity.getWindowManager());
        java.lang.reflect.Field viewsField =
            wmGlobal.getClass().getDeclaredField("mViews");
        viewsField.setAccessible(true);
        @SuppressWarnings("unchecked")
        java.util.ArrayList<View> allViews =
            (java.util.ArrayList<View>) viewsField.get(wmGlobal);
        for (View v : allViews) {
          if (v == null) continue;
          if (v == activity.getWindow().getDecorView()) continue;
          applyToDialogDecorView(v, activity);
        }
      } catch (Throwable t) {
        Log.w("UtilsModule", "applySystemBarsHidden: failed to iterate windows", t);
      }

      activity.getWindow().getDecorView().postDelayed(() -> notifyBottomInsetChanged(activity), 150);
    });
  }

  private static void applyToWindow(Window window, Activity activity) {
    View decorView = window.getDecorView();
    // 开关关闭时交回系统避让（true = 内容不伸到系统栏下方）
    WindowCompat.setDecorFitsSystemWindows(window, !immersiveFullscreen);
    boolean immersive = navigationBarHidden || statusBarHidden;
    int windowBackground = immersive ? android.graphics.Color.BLACK : android.graphics.Color.TRANSPARENT;
    decorView.setBackgroundColor(windowBackground);
    View contentView = window.findViewById(android.R.id.content);
    if (contentView != null) contentView.setBackgroundColor(windowBackground);
    window.clearFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
    if (immersiveFullscreen) {
      window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
      window.setNavigationBarColor(
        navigationBarHidden ? android.graphics.Color.BLACK : android.graphics.Color.TRANSPARENT
      );
    } else {
      // 非沉浸式：让系统自己绘制导航栏，App 不再铺到它下面
      window.clearFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
      window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
    }
    int layoutFlags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE;
    if (immersiveFullscreen) {
      layoutFlags |= View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
    }
    if (navigationBarHidden || statusBarHidden) {
      layoutFlags |= View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
    }
    if (navigationBarHidden) layoutFlags |= View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
    if (statusBarHidden) layoutFlags |= View.SYSTEM_UI_FLAG_FULLSCREEN;
    decorView.setSystemUiVisibility(layoutFlags);
    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
    controller.setSystemBarsBehavior(
      WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    );
    controller.setAppearanceLightNavigationBars(false);
    if (navigationBarHidden) controller.hide(WindowInsetsCompat.Type.navigationBars());
    else controller.show(WindowInsetsCompat.Type.navigationBars());
    if (statusBarHidden) controller.hide(WindowInsetsCompat.Type.statusBars());
    else controller.show(WindowInsetsCompat.Type.statusBars());
    Log.i("UtilsModule", "applySystemBarsHidden navigation=" + navigationBarHidden + " status=" + statusBarHidden);
  }

  private static void applyToDialogDecorView(View decorView, Activity activity) {
    try {
      int layoutFlags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE;
      if (immersiveFullscreen) {
        layoutFlags |= View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
          | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
      }
      if (navigationBarHidden || statusBarHidden) {
        layoutFlags |= View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
      }
      if (navigationBarHidden) layoutFlags |= View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
      if (statusBarHidden) layoutFlags |= View.SYSTEM_UI_FLAG_FULLSCREEN;
      decorView.setSystemUiVisibility(layoutFlags);
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        if (decorView.getWindowInsetsController() != null) {
          if (navigationBarHidden) {
            decorView.getWindowInsetsController().hide(android.view.WindowInsets.Type.navigationBars());
          } else {
            decorView.getWindowInsetsController().show(android.view.WindowInsets.Type.navigationBars());
          }
          if (statusBarHidden) {
            decorView.getWindowInsetsController().hide(android.view.WindowInsets.Type.statusBars());
          } else {
            decorView.getWindowInsetsController().show(android.view.WindowInsets.Type.statusBars());
          }
          decorView.getWindowInsetsController().setSystemBarsBehavior(
              android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
          );
        }
      }
      Log.i("UtilsModule", "applyToDialogDecorView navigation=" + navigationBarHidden + " status=" + statusBarHidden);
    } catch (Throwable t) {
      Log.w("UtilsModule", "applyToDialogDecorView failed", t);
    }
  }

  @ReactMethod
  public void setSystemBarsHidden(boolean hidden) {
    navigationBarHidden = hidden;
    statusBarHidden = hidden;
    Activity currentActivity = reactContext.getCurrentActivity();
    if (currentActivity == null) return;
    applySystemBarsHidden(currentActivity);
  }

  @ReactMethod
  public void setSystemBarsVisibility(boolean navigationHidden, boolean statusHidden) {
    navigationBarHidden = navigationHidden;
    statusBarHidden = statusHidden;
    Activity currentActivity = reactContext.getCurrentActivity();
    if (currentActivity == null) return;
    applySystemBarsHidden(currentActivity);
  }

  @ReactMethod
  public void setImmersiveFullscreen(boolean enabled) {
    immersiveFullscreen = enabled;
    try {
      reactContext.getSharedPreferences(PREF_SYSTEM_BARS, Context.MODE_PRIVATE)
        .edit().putBoolean(PREF_IMMERSIVE_FULLSCREEN, enabled).apply();
    } catch (Throwable ignored) {}
    Activity currentActivity = reactContext.getCurrentActivity();
    if (currentActivity != null) applySystemBarsHidden(currentActivity);
  }
  private final ReactApplicationContext reactContext;

  @ReactMethod
  public void setStartupThemeMode(String mode) {
    if (!"dark".equals(mode) && !"light".equals(mode) && !"system".equals(mode)) return;
    reactContext
      .getSharedPreferences("lx_startup_theme", Context.MODE_PRIVATE)
      .edit()
      .putString("mode", mode)
      .apply();
    Activity currentActivity = reactContext.getCurrentActivity();
    if (currentActivity != null) {
      currentActivity.runOnUiThread(() -> {
        boolean dark = "dark".equals(mode)
          || ("system".equals(mode)
            && (currentActivity.getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
              == android.content.res.Configuration.UI_MODE_NIGHT_YES);
        currentActivity.getWindow().setBackgroundDrawableResource(
          dark ? com.lxwalnut.music.mobile.R.color.window_background_dark : com.lxwalnut.music.mobile.R.color.window_background
        );
      });
    }
  }

  private int listenerCount = 0;

  UtilsEvent utilsEvent;

  UtilsModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
    utilsEvent = new UtilsEvent(reactContext);
    instance = this;
    immersiveFullscreen = isImmersiveFullscreen(reactContext);
    registerScreenBroadcastReceiver();
    registerDisplayEnvironmentListeners();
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

  /** 写入 USB 投屏连接状态（供下次冷启动 / 车机点击拉起时读取）。 */
  private void setCarUsbConnected(boolean connected) {
    try {
      SharedPreferences sp =
          reactContext.getSharedPreferences(CAR_USB_PREF, Context.MODE_PRIVATE);
      sp.edit()
          .putBoolean(CAR_USB_CONNECTED_KEY, connected)
          .putLong(CAR_USB_UPDATED_AT_KEY, System.currentTimeMillis())
          .apply();
      Log.i(TAG_CAR_MODE, "[CarModeCast] persisted usbConnected=" + connected);
    } catch (Throwable t) {
      Log.w(TAG_CAR_MODE, "[CarModeCast] persist usb state failed", t);
    }
  }

  /**
   * 读取持久化的 USB 投屏连接状态，带时间戳防过期：拔线若漏广播，
   * 一段时间后记录自动失效，避免手机正常使用时被误判为车机。
   */
  private boolean isCarUsbConnectedPersisted() {
    try {
      SharedPreferences sp =
          reactContext.getSharedPreferences(CAR_USB_PREF, Context.MODE_PRIVATE);
      boolean connected = sp.getBoolean(CAR_USB_CONNECTED_KEY, false);
      long updatedAt = sp.getLong(CAR_USB_UPDATED_AT_KEY, 0L);
      if (!connected) return false;
      if (updatedAt <= 0L || System.currentTimeMillis() - updatedAt > CAR_USB_STALE_MS) {
        return false;
      }
      return true;
    } catch (Throwable t) {
      Log.w(TAG_CAR_MODE, "[CarModeCast] read persisted usb state failed", t);
      return false;
    }
  }

  /**
   * 注册显示环境变化监听。UiMode 由 CAR/NORMAL 切换、外屏/投屏 Display 新增或移除、
   * USB 投屏线拔除时，
   * 主动通知 JS 重新读取 getDisplayEnvironment() 并判定是否进入/退出车机模式。
   * 所有注册都包在 try/catch 中，避免个别机型系统服务异常导致模块初始化失败。
   */
  private void registerDisplayEnvironmentListeners() {
    // 1) UiMode / 配置变化（UiModeManager 切 CAR、screenLayout 变化等）
    try {
      IntentFilter configFilter = new IntentFilter(Intent.ACTION_CONFIGURATION_CHANGED);
      // 部分厂商投屏（vivo JoviInCar / 百度 CarLife）通过 UiModeManager.enableCarMode() 通知。
      configFilter.addAction("android.app.action.ENTER_CAR_MODE");
      configFilter.addAction("android.app.action.EXIT_CAR_MODE");
      // vivo JoviInCar / 百度 CarLife 走 USB 数据线连接，拔线是"断开投屏"最确定的
      // 物理信号。部分机型断开后 UiModeManager 仍停留在 CAR、虚拟 Display 也不移除，
      // 只靠环境信号无法判定断开，因此监听 USB device/accessory detach 广播。
      configFilter.addAction("android.hardware.usb.action.USB_DEVICE_DETACHED");
      configFilter.addAction("android.hardware.usb.action.USB_ACCESSORY_DETACHED");
      // USB 插入同样监听：CarLife/JoviInCar 通过 USB 连接投屏，插入即视为
      // 车机侧连接，触发 JS 重新武装并进入车机模式。
      configFilter.addAction("android.hardware.usb.action.USB_DEVICE_ATTACHED");
      configFilter.addAction("android.hardware.usb.action.USB_ACCESSORY_ATTACHED");
      displayConfigReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
          String action = intent == null ? null : intent.getAction();
          String reason = "configuration_changed";
          if ("android.app.action.ENTER_CAR_MODE".equals(action)) reason = "enter_car_mode";
          else if ("android.app.action.EXIT_CAR_MODE".equals(action)) reason = "exit_car_mode";
          else if ("android.hardware.usb.action.USB_DEVICE_DETACHED".equals(action)
              || "android.hardware.usb.action.USB_ACCESSORY_DETACHED".equals(action)) {
            reason = "usb_detached";
          } else if ("android.hardware.usb.action.USB_DEVICE_ATTACHED".equals(action)
              || "android.hardware.usb.action.USB_ACCESSORY_ATTACHED".equals(action)) {
            reason = "usb_attached";
          }
          // 持久化 USB 投屏连接状态：插入/CAR 进入 -> 记住连接；拔线/CAR 退出 -> 清除。
          if ("usb_attached".equals(reason) || "enter_car_mode".equals(reason)) {
            setCarUsbConnected(true);
          } else if ("usb_detached".equals(reason) || "exit_car_mode".equals(reason)) {
            setCarUsbConnected(false);
          }
          Log.i(TAG_CAR_MODE, "[CarModeCast] signal action=" + action + " reason=" + reason);
          utilsEvent.sendDisplayEnvironmentChanged(reason);
        }
      };
      reactContext.registerReceiver(displayConfigReceiver, configFilter);
      Log.i(TAG_CAR_MODE, "[CarModeCast] registered ACTION_CONFIGURATION_CHANGED receiver");
    } catch (Throwable t) {
      Log.w(TAG_CAR_MODE, "[CarModeCast] register config receiver failed", t);
    }

    // 2) 外屏 / 投屏 Display 变化（FLAG_PRESENTATION 类的 Display 新增/移除/变更）
    try {
      displayManager =
          (DisplayManager) reactContext.getSystemService(Context.DISPLAY_SERVICE);
      if (displayManager != null) {
        displayListener = new DisplayManager.DisplayListener() {
          @Override
          public void onDisplayAdded(int displayId) {
            Log.i(TAG_CAR_MODE, "[CarModeCast] signal display added id=" + displayId);
            utilsEvent.sendDisplayEnvironmentChanged("display_added");
          }

          @Override
          public void onDisplayRemoved(int displayId) {
            Log.i(TAG_CAR_MODE, "[CarModeCast] signal display removed id=" + displayId);
            utilsEvent.sendDisplayEnvironmentChanged("display_removed");
          }

          @Override
          public void onDisplayChanged(int displayId) {
            Log.i(TAG_CAR_MODE, "[CarModeCast] signal display changed id=" + displayId);
            utilsEvent.sendDisplayEnvironmentChanged("display_changed");
          }
        };
        displayManager.registerDisplayListener(displayListener, null);
        Log.i(TAG_CAR_MODE, "[CarModeCast] registered DisplayListener");
      }
    } catch (Throwable t) {
      Log.w(TAG_CAR_MODE, "[CarModeCast] register DisplayListener failed", t);
    }
  }

  /** 模块销毁时反注册，避免 ReactContext 泄露。 */
  @Override
  public void onCatalystInstanceDestroy() {
    try {
      if (displayConfigReceiver != null) {
        reactContext.unregisterReceiver(displayConfigReceiver);
        displayConfigReceiver = null;
      }
    } catch (Throwable ignored) {
    }
    try {
      if (displayManager != null && displayListener != null) {
        displayManager.unregisterDisplayListener(displayListener);
        displayListener = null;
        displayManager = null;
      }
    } catch (Throwable ignored) {
    }
    super.onCatalystInstanceDestroy();
  }

  @ReactMethod
  public void exitApp(String reason) {
    String exitReason = reason == null || reason.isEmpty() ? "Unknown" : reason;
    Log.e("LX_EXIT", "主动退出 reason=" + exitReason);
    Activity currentActivity = reactContext.getCurrentActivity();
    if (currentActivity == null) {
      Log.e("LX_EXIT", "当前 Activity 为空，killProcess reason=" + exitReason);
      android.os.Process.killProcess(android.os.Process.myPid());
    } else {
      Log.e("LX_EXIT", "finishAndRemoveTask reason=" + exitReason + " task=" + currentActivity.getTaskId());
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

  private static ServerSocket proxyServerSocket = null;
  private static volatile boolean proxyRunning = false;
  private static final Object proxyLock = new Object();
  private static volatile boolean proxyStarting = false;
  private static final Set<Socket> activeProxyClients = Collections.synchronizedSet(new HashSet<>());
  private static volatile String activeProxySessionId = "";

  private static final java.util.Map<String, ProxyRelay> proxyRelays =
      new java.util.concurrent.ConcurrentHashMap<>();
  private static final long PROXY_RELAY_TTL_MS = 12 * 60 * 60 * 1000L;

  private static final class ProxyRelay {
    final String url;
    final double offsetSeconds;
    final double durationSeconds;
    final long createdAt;

    ProxyRelay(String url, double offsetSeconds, double durationSeconds, long createdAt) {
      this.url = url;
      this.offsetSeconds = offsetSeconds;
      this.durationSeconds = durationSeconds;
      this.createdAt = createdAt;
    }
  }

  @ReactMethod
  public void registerProxyToken(
      String token, String url, double offsetSeconds, double durationSeconds, Promise promise) {
    if (token == null || token.isEmpty() || url == null || url.isEmpty()) {
      promise.reject("PROXY_TOKEN_INVALID", "token/url required");
      return;
    }
    long now = System.currentTimeMillis();
    for (java.util.Map.Entry<String, ProxyRelay> entry : proxyRelays.entrySet()) {
      if (now - entry.getValue().createdAt > PROXY_RELAY_TTL_MS) proxyRelays.remove(entry.getKey());
    }
    proxyRelays.put(token, new ProxyRelay(url, offsetSeconds, durationSeconds, now));
    Log.i("UtilsModule", "[XiaoAIProxy] relay_registered token=" + token + " offset=" + offsetSeconds
        + " duration=" + durationSeconds + " total=" + proxyRelays.size());
    promise.resolve(true);
  }

  private static String proxyRefererFor(String url) {
    if (url == null) return null;
    return (url.contains("qq.com") || url.contains("qqmusic")) ? "https://y.qq.com/" : null;
  }

  @ReactMethod
  public void activateProxySession(String sessionId, Promise promise) {
    activeProxySessionId = sessionId == null ? "" : sessionId;
    int closed = 0;
    synchronized (activeProxyClients) {
      for (Socket socket : new ArrayList<>(activeProxyClients)) {
        try {
          socket.close();
          closed++;
        } catch (Exception ignore) {}
      }
      activeProxyClients.clear();
    }
    Log.i("UtilsModule", "[XiaoAISeek][" + activeProxySessionId + "] activated proxy session; closed=" + closed);
    emitXiaoaiSeekLog(activeProxySessionId, "proxy-session-activated", "closedOldStreams=" + closed);
    promise.resolve(closed);
  }

  @ReactMethod
  public void startProxyServer(final int port, final Promise promise) {
    synchronized (proxyLock) {
      if (proxyRunning && proxyServerSocket != null && !proxyServerSocket.isClosed()) {
        promise.resolve(proxyServerSocket.getLocalPort());
        return;
      }
      while (proxyStarting) {
        try { proxyLock.wait(); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
      }
      if (proxyRunning && proxyServerSocket != null && !proxyServerSocket.isClosed()) {
        promise.resolve(proxyServerSocket.getLocalPort());
        return;
      }
      proxyStarting = true;
    }
    new Thread(new Runnable() {
      public void run() {
        try {
          ServerSocket bindCandidate = null;
          Exception bindError = null;
          for (int candidate = port; candidate < port + 8; candidate++) {
            try {
              ServerSocket candidateSocket = new ServerSocket();
              candidateSocket.setReuseAddress(true);
              candidateSocket.bind(new InetSocketAddress(candidate));
              bindCandidate = candidateSocket;
              if (candidate != port) {
                Log.w("UtilsModule", "proxy_port_shifted from=" + port + " to=" + candidate);
              }
              break;
            } catch (Exception e) {
              bindError = e;
              Log.w("UtilsModule", "proxy_bind_failed port=" + candidate + " reason=" + e.getMessage());
            }
          }
          if (bindCandidate == null) {
            throw bindError != null ? bindError : new Exception("proxy bind failed");
          }
          final ServerSocket ss = bindCandidate;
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

  private static class ProxySeekInfo {
    final long offset;
    final long size;

    ProxySeekInfo(long offset, long size) {
      this.offset = offset;
      this.size = size;
    }
  }

  private long contentRangeTotal(String value) {
    if (value == null) return 0;
    int slash = value.lastIndexOf('/');
    if (slash < 0) return 0;
    try { return Long.parseLong(value.substring(slash + 1)); }
    catch (NumberFormatException e) { return 0; }
  }

  private long contentRangeStart(String value) {
    if (value == null) return 0;
    int space = value.indexOf(' ');
    int dash = value.indexOf('-');
    if (dash < 0) return 0;
    try { return Long.parseLong(value.substring(space >= 0 ? space + 1 : 0, dash)); }
    catch (NumberFormatException e) { return 0; }
  }

  private byte[] readLimited(InputStream input, int limit) throws java.io.IOException {
    ByteArrayOutputStream output = new ByteArrayOutputStream();
    byte[] buffer = new byte[8192];
    int remaining = limit;
    while (remaining > 0) {
      int count = input.read(buffer, 0, Math.min(buffer.length, remaining));
      if (count < 0) break;
      output.write(buffer, 0, count);
      remaining -= count;
    }
    return output.toByteArray();
  }

  private int mp3FrameLength(byte[] data, int offset) {
    if (offset + 4 > data.length || (data[offset] & 0xff) != 0xff || (data[offset + 1] & 0xe0) != 0xe0) return 0;
    int versionBits = (data[offset + 1] >> 3) & 3;
    int layerBits = (data[offset + 1] >> 1) & 3;
    int bitrateIndex = (data[offset + 2] >> 4) & 15;
    int sampleIndex = (data[offset + 2] >> 2) & 3;
    if (versionBits == 1 || layerBits != 1 || bitrateIndex == 0 || bitrateIndex == 15 || sampleIndex == 3) return 0;
    int[] mpeg1Bitrates = {0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0};
    int[] mpeg2Bitrates = {0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0};
    int[] sampleRates = {44100, 48000, 32000};
    boolean mpeg1 = versionBits == 3;
    int bitrate = (mpeg1 ? mpeg1Bitrates[bitrateIndex] : mpeg2Bitrates[bitrateIndex]) * 1000;
    int sampleRate = sampleRates[sampleIndex] / (mpeg1 ? 1 : versionBits == 2 ? 2 : 4);
    int padding = (data[offset + 2] >> 1) & 1;
    return (mpeg1 ? 144 : 72) * bitrate / sampleRate + padding;
  }

  private int findMp3Frame(byte[] data, int start) {
    for (int offset = Math.max(0, start); offset + 4 <= data.length; offset++) {
      int length = mp3FrameLength(data, offset);
      if (length <= 0 || offset + length + 4 > data.length) continue;
      if (mp3FrameLength(data, offset + length) > 0) return offset;
    }
    return -1;
  }

  private long readUnsignedInt(byte[] data, int offset) {
    if (offset < 0 || offset + 4 > data.length) return 0;
    return ((long) (data[offset] & 0xff) << 24)
      | ((long) (data[offset + 1] & 0xff) << 16)
      | ((long) (data[offset + 2] & 0xff) << 8)
      | (long) (data[offset + 3] & 0xff);
  }

  private boolean asciiEquals(byte[] data, int offset, String value) {
    if (offset < 0 || offset + value.length() > data.length) return false;
    for (int index = 0; index < value.length(); index++) {
      if ((char) data[offset + index] != value.charAt(index)) return false;
    }
    return true;
  }

  private long estimateMp3Offset(byte[] head, int firstFrame, long sourceSize, double fraction) {
    int versionBits = (head[firstFrame + 1] >> 3) & 3;
    boolean mono = (head[firstFrame + 3] & 0xc0) == 0xc0;
    int sideInfoLength = versionBits == 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
    int xingOffset = firstFrame + 4 + sideInfoLength;
    for (int markerOffset : new int[] { xingOffset, firstFrame + 32 }) {
      if (asciiEquals(head, markerOffset, "VBRI") && markerOffset + 18 <= head.length) {
        long bytes = readUnsignedInt(head, markerOffset + 10);
        if (bytes > firstFrame) return firstFrame + (long) ((bytes - firstFrame) * fraction);
      }
      if (!asciiEquals(head, markerOffset, "Xing") && !asciiEquals(head, markerOffset, "Info")) continue;
      long flags = readUnsignedInt(head, markerOffset + 4);
      int cursor = markerOffset + 8;
      if ((flags & 0x01) != 0) cursor += 4;
      long bytes = 0;
      if ((flags & 0x02) != 0) {
        bytes = readUnsignedInt(head, cursor);
        cursor += 4;
      }
      if ((flags & 0x04) != 0 && cursor + 100 <= head.length && bytes > firstFrame) {
        double scaled = fraction * 99;
        int index = Math.min(99, (int) Math.floor(scaled));
        int next = Math.min(99, index + 1);
        double part = (head[cursor + index] & 0xff)
          + ((head[cursor + next] & 0xff) - (head[cursor + index] & 0xff)) * (scaled - index);
        return firstFrame + (long) ((bytes - firstFrame) * part / 256d);
      }
      if (bytes > firstFrame) return firstFrame + (long) ((bytes - firstFrame) * fraction);
    }
    return firstFrame + (long) ((sourceSize - firstFrame) * fraction);
  }

  private void emitXiaoaiSeekLog(String traceId, String stage, String message) {
    try {
      WritableMap params = Arguments.createMap();
      params.putString("traceId", traceId == null ? "no-trace" : traceId);
      params.putString("stage", stage);
      params.putString("message", message);
      utilsEvent.sendEvent(utilsEvent.XIAOAI_SEEK_LOG, params);
    } catch (Exception ignored) {}
  }

  private ProxySeekInfo locateMp3Offset(String url, double offsetSeconds, double durationSeconds, String traceId) throws Exception {
    Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] probe start target=" + offsetSeconds + " duration=" + durationSeconds);
    emitXiaoaiSeekLog(traceId, "native-probe-start", "target=" + offsetSeconds + " duration=" + durationSeconds);
    HttpURLConnection probe = (HttpURLConnection) new URL(url).openConnection();
    probe.setInstanceFollowRedirects(true);
    probe.setRequestProperty("User-Agent", "Mozilla/5.0");
    String probeReferer = proxyRefererFor(url);
    if (probeReferer != null) probe.setRequestProperty("Referer", probeReferer);
    probe.setRequestProperty("Range", "bytes=0-262143");
    int code = probe.getResponseCode();
    Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] probe response code=" + code + " contentRange=" + probe.getHeaderField("Content-Range") + " contentType=" + probe.getContentType());
    emitXiaoaiSeekLog(traceId, "native-probe-response", "code=" + code + " contentRange=" + probe.getHeaderField("Content-Range") + " contentType=" + probe.getContentType());
    if (code != 200 && code != 206) throw new java.io.IOException("upstream " + code);
    String contentType = String.valueOf(probe.getContentType()).toLowerCase(Locale.ROOT);
    if (!contentType.contains("mpeg") && !url.toLowerCase(Locale.ROOT).split("\\?")[0].endsWith(".mp3")) {
      probe.disconnect();
      throw new java.io.IOException("seek only supports MP3");
    }
    long sourceSize = contentRangeTotal(probe.getHeaderField("Content-Range"));
    if (sourceSize <= 0) sourceSize = probe.getContentLengthLong();
    byte[] head;
    try (InputStream input = probe.getInputStream()) { head = readLimited(input, 262144); }
    finally { probe.disconnect(); }
    if (sourceSize <= 0) throw new java.io.IOException("unknown source size");
    int firstFrame = findMp3Frame(head, 0);
    if (firstFrame < 0) throw new java.io.IOException("MP3 frame not found");
    double fraction = Math.max(0, Math.min(offsetSeconds, durationSeconds)) / durationSeconds;
    long estimate = Math.max(firstFrame, Math.min(sourceSize - 1, estimateMp3Offset(head, firstFrame, sourceSize, fraction)));
    Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] offset estimate sourceSize=" + sourceSize + " firstFrame=" + firstFrame + " fraction=" + fraction + " estimate=" + estimate);
    emitXiaoaiSeekLog(traceId, "native-offset-estimate", "sourceSize=" + sourceSize + " firstFrame=" + firstFrame + " fraction=" + fraction + " estimate=" + estimate);
    long windowStart = Math.max(0, estimate - 4096);
    long windowEnd = Math.min(sourceSize - 1, estimate + 65535);
    HttpURLConnection frameConnection = (HttpURLConnection) new URL(url).openConnection();
    frameConnection.setInstanceFollowRedirects(true);
    frameConnection.setRequestProperty("User-Agent", "Mozilla/5.0");
    if (probeReferer != null) frameConnection.setRequestProperty("Referer", probeReferer);
    frameConnection.setRequestProperty("Range", "bytes=" + windowStart + "-" + windowEnd);
    int frameCode = frameConnection.getResponseCode();
    Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] frame probe code=" + frameCode + " requested=" + windowStart + "-" + windowEnd + " contentRange=" + frameConnection.getHeaderField("Content-Range"));
    emitXiaoaiSeekLog(traceId, "native-frame-probe", "code=" + frameCode + " requested=" + windowStart + "-" + windowEnd + " contentRange=" + frameConnection.getHeaderField("Content-Range"));
    if (frameCode != 206) {
      frameConnection.disconnect();
      throw new java.io.IOException("upstream does not support byte ranges");
    }
    long actualStart = contentRangeStart(frameConnection.getHeaderField("Content-Range"));
    byte[] window;
    try (InputStream input = frameConnection.getInputStream()) { window = readLimited(input, 69632); }
    finally { frameConnection.disconnect(); }
    int targetStart = (int) Math.max(0, estimate - actualStart);
    int frame = findMp3Frame(window, targetStart);
    if (frame < 0) frame = findMp3Frame(window, Math.max(0, targetStart - 4096));
    if (frame < 0) throw new java.io.IOException("target MP3 frame not found");
    long sourceOffset = actualStart + frame;
    Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] frame aligned actualStart=" + actualStart + " frame=" + frame + " sourceOffset=" + sourceOffset);
    emitXiaoaiSeekLog(traceId, "native-frame-aligned", "actualStart=" + actualStart + " frame=" + frame + " sourceOffset=" + sourceOffset);
    return new ProxySeekInfo(sourceOffset, sourceSize);
  }
  private static boolean isLocalFileTarget(String url) {
    if (url == null || url.isEmpty()) return false;
    String lower = url.toLowerCase(Locale.ROOT);
    if (lower.startsWith("content://")) return true;
    if (lower.startsWith("file://")) return true;
    return url.charAt(0) == '/';
  }

  private static final class LocalSource implements java.io.Closeable {
    final java.io.FileInputStream stream;
    final java.nio.channels.FileChannel channel;
    final long size;
    final String pathHint;
    final String mime;

    LocalSource(java.io.FileInputStream stream, long size, String pathHint, String mime) {
      this.stream = stream;
      this.channel = stream.getChannel();
      this.size = size;
      this.pathHint = pathHint;
      this.mime = mime;
    }

    @Override
    public void close() {
      try { channel.close(); } catch (Exception ignore) {}
      try { stream.close(); } catch (Exception ignore) {}
    }
  }

  private LocalSource openLocalSource(String url) throws Exception {
    String lower = url.toLowerCase(Locale.ROOT);
    if (lower.startsWith("content://")) {
      android.net.Uri uri = android.net.Uri.parse(url);
      android.content.ContentResolver resolver = getReactApplicationContext().getContentResolver();
      android.content.res.AssetFileDescriptor afd = resolver.openAssetFileDescriptor(uri, "r");
      if (afd == null) return null;
      java.io.FileInputStream stream = afd.createInputStream();
      if (stream == null) {
        afd.close();
        return null;
      }
      long size = afd.getLength();
      if (size <= 0) size = stream.getChannel().size();
      String mime = null;
      try { mime = resolver.getType(uri); } catch (Exception ignore) {}
      return new LocalSource(stream, size, url, mime);
    }
    String path = lower.startsWith("file://") ? url.substring(7) : url;
    java.io.File file = new java.io.File(path);
    if (!file.isFile() || file.length() <= 0) return null;
    return new LocalSource(new java.io.FileInputStream(file), file.length(), path, null);
  }

  private byte[] readLocalRange(LocalSource source, long start, int length) throws Exception {
    if (length <= 0 || start < 0 || start >= source.size) return new byte[0];
    int capped = (int) Math.min((long) length, source.size - start);
    byte[] buffer = new byte[capped];
    source.channel.position(start);
    int read = 0;
    while (read < capped) {
      int count = source.channel.read(java.nio.ByteBuffer.wrap(buffer, read, capped - read));
      if (count <= 0) break;
      read += count;
    }
    return read == capped ? buffer : java.util.Arrays.copyOf(buffer, read);
  }

  private ProxySeekInfo locateLocalMp3Offset(
      LocalSource source, double offsetSeconds, double durationSeconds, String traceId) throws Exception {
    long sourceSize = source.size;
    if (sourceSize <= 0) throw new java.io.IOException("unknown source size");
    String hint = source.pathHint.toLowerCase(Locale.ROOT);
    int queryIndex = hint.indexOf('?');
    if (queryIndex >= 0) hint = hint.substring(0, queryIndex);
    if (!hint.endsWith(".mp3")) throw new java.io.IOException("seek only supports MP3");
    byte[] head = readLocalRange(source, 0, (int) Math.min(262144L, sourceSize));
    int firstFrame = findMp3Frame(head, 0);
    if (firstFrame < 0) throw new java.io.IOException("MP3 frame not found");
    double fraction = Math.max(0, Math.min(offsetSeconds, durationSeconds)) / durationSeconds;
    long estimate = Math.max(firstFrame, Math.min(sourceSize - 1,
        estimateMp3Offset(head, firstFrame, sourceSize, fraction)));
    long windowStart = Math.max(0, estimate - 4096);
    byte[] window = readLocalRange(source, windowStart, (int) Math.min(69632L, sourceSize - windowStart));
    int targetStart = (int) Math.max(0, estimate - windowStart);
    int frame = findMp3Frame(window, targetStart);
    if (frame < 0) frame = findMp3Frame(window, Math.max(0, targetStart - 4096));
    if (frame < 0) throw new java.io.IOException("target MP3 frame not found");
    long sourceOffset = windowStart + frame;
    Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] local frame aligned window=" + windowStart
        + " frame=" + frame + " sourceOffset=" + sourceOffset);
    emitXiaoaiSeekLog(traceId, "native-frame-aligned",
        "localWindow=" + windowStart + " frame=" + frame + " sourceOffset=" + sourceOffset);
    return new ProxySeekInfo(sourceOffset, sourceSize);
  }

  private void serveLocalFile(
      OutputStream out,
      String url,
      String range,
      double offsetSeconds,
      double durationSeconds,
      String traceId) throws Exception {
    LocalSource source = null;
    try {
      source = openLocalSource(url);
      if (source == null) {
        Log.w("UtilsModule", "[XiaoAIProxy][" + traceId + "] local open failed url=" + url);
        emitXiaoaiSeekLog(traceId, "local-open-failed", url);
        writeProxyResponseHead(out, 404, "text/plain", 9, null);
        out.write("not found".getBytes(StandardCharsets.UTF_8));
        out.flush();
        return;
      }
      long sourceOffset = 0;
      long prefixLength = 0;
      if (offsetSeconds > 0 && durationSeconds > 0) {
        String ext = localFileExtension(source.pathHint);
        try {
          if (ext.equals(".mp3")) {
            sourceOffset = locateLocalMp3Offset(source, offsetSeconds, durationSeconds, traceId).offset;
          } else if (ext.equals(".flac")) {
            long[] flacSeek = locateLocalFlacOffset(source, offsetSeconds, durationSeconds, traceId);
            sourceOffset = flacSeek[0];
            prefixLength = flacSeek[1];
          } else {
            Log.w("UtilsModule", "[XiaoAISeek][" + traceId + "] local seek unsupported ext=" + ext);
            emitXiaoaiSeekLog(traceId, "local-seek-unsupported", ext);
          }
        } catch (Exception seekError) {
          Log.w("UtilsModule", "[XiaoAISeek][" + traceId + "] local seek ignored: " + seekError.getMessage());
          emitXiaoaiSeekLog(traceId, "local-seek-ignored", String.valueOf(seekError.getMessage()));
          sourceOffset = 0;
          prefixLength = 0;
        }
      }
      if (sourceOffset >= source.size) {
        sourceOffset = 0;
        prefixLength = 0;
      }
      long virtualSize = Math.max(0, prefixLength + (source.size - sourceOffset));
      if (virtualSize <= 0) {
        writeProxyResponseHead(out, 404, "text/plain", 9, null);
        out.write("not found".getBytes(StandardCharsets.UTF_8));
        out.flush();
        return;
      }
      long[] requested = parseByteRange(range, virtualSize);
      long start = requested == null ? 0 : requested[0];
      long end = requested == null ? virtualSize - 1 : requested[1];
      if (end < start) {
        writeProxyResponseHead(out, 416, "text/plain", 0, null);
        out.flush();
        return;
      }
      long length = end - start + 1;
      boolean partial = sourceOffset > 0 || prefixLength > 0 || requested != null;
      String contentRange = partial ? "bytes " + start + "-" + end + "/" + virtualSize : null;
      String contentType = source.mime != null && !source.mime.isEmpty()
          ? source.mime
          : fixContentType(url, null);
      writeProxyResponseHead(out, partial ? 206 : 200, contentType, length, contentRange);
      Log.i("UtilsModule", "[XiaoAIProxy][" + traceId + "] local serve size=" + source.size
          + " offset=" + sourceOffset + " prefix=" + prefixLength
          + " range=" + start + "-" + end + " partial=" + partial);
      long cursor = start;
      long written = 0;
      if (prefixLength > 0 && cursor < prefixLength) {
        long prefixEnd = Math.min(end, prefixLength - 1);
        written += streamLocal(source, cursor, prefixEnd - cursor + 1, out);
        cursor = prefixEnd + 1;
      }
      if (cursor <= end) {
        long filePosition = sourceOffset + (cursor - prefixLength);
        written += streamLocal(source, filePosition, end - cursor + 1, out);
      }
      out.flush();
      emitXiaoaiSeekLog(traceId, "local-stream-complete", "bytes=" + written + "/" + length);
    } finally {
      if (source != null) source.close();
    }
  }

  private long streamLocal(LocalSource source, long fileStart, long length, OutputStream out)
      throws Exception {
    if (length <= 0 || fileStart < 0 || fileStart >= source.size) return 0;
    long capped = Math.min(length, source.size - fileStart);
    source.channel.position(fileStart);
    byte[] buffer = new byte[65536];
    long written = 0;
    while (written < capped) {
      int want = (int) Math.min((long) buffer.length, capped - written);
      int count = source.channel.read(java.nio.ByteBuffer.wrap(buffer, 0, want));
      if (count <= 0) break;
      out.write(buffer, 0, count);
      written += count;
    }
    return written;
  }

  private static String localFileExtension(String pathHint) {
    String hint = pathHint == null ? "" : pathHint.toLowerCase(Locale.ROOT);
    int queryIndex = hint.indexOf('?');
    if (queryIndex >= 0) hint = hint.substring(0, queryIndex);
    int dot = hint.lastIndexOf('.');
    int slash = hint.lastIndexOf('/');
    return dot > slash ? hint.substring(dot) : "";
  }

  private long[] locateLocalFlacOffset(
      LocalSource source, double offsetSeconds, double durationSeconds, String traceId)
      throws Exception {
    long sourceSize = source.size;
    if (sourceSize <= 0) throw new java.io.IOException("unknown source size");
    long audioStart = locateFlacAudioStart(source);
    if (audioStart <= 0 || audioStart >= sourceSize) {
      throw new java.io.IOException("FLAC audio start not found");
    }
    double fraction = Math.max(0, Math.min(offsetSeconds, durationSeconds)) / durationSeconds;
    long estimate = audioStart + (long) ((sourceSize - audioStart) * fraction);
    long windowStart = Math.max(audioStart, estimate - 8192);
    int windowLength = (int) Math.min(131072L, sourceSize - windowStart);
    byte[] window = readLocalRange(source, windowStart, windowLength);
    int targetStart = (int) Math.max(0, estimate - windowStart);
    int frame = findFlacFrame(window, targetStart);
    if (frame < 0) frame = findFlacFrame(window, 0);
    if (frame < 0) throw new java.io.IOException("target FLAC frame not found");
    long sourceOffset = windowStart + frame;
    Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] flac seek audioStart=" + audioStart
        + " window=" + windowStart + " frame=" + frame + " sourceOffset=" + sourceOffset);
    emitXiaoaiSeekLog(traceId, "native-frame-aligned",
        "flac audioStart=" + audioStart + " window=" + windowStart + " frame=" + frame
            + " sourceOffset=" + sourceOffset);
    return new long[] { sourceOffset, audioStart };
  }

  private long locateFlacAudioStart(LocalSource source) throws Exception {
    byte[] marker = readLocalRange(source, 0, 4);
    if (marker.length < 4 || marker[0] != 'f' || marker[1] != 'L' || marker[2] != 'a'
        || marker[3] != 'C') {
      throw new java.io.IOException("not a FLAC stream");
    }
    long position = 4;
    while (position + 4 <= source.size) {
      byte[] header = readLocalRange(source, position, 4);
      if (header.length < 4) break;
      boolean last = (header[0] & 0x80) != 0;
      long blockLength = ((long) (header[1] & 0xff) << 16)
          | ((long) (header[2] & 0xff) << 8)
          | (long) (header[3] & 0xff);
      position += 4 + blockLength;
      if (last) return position;
    }
    throw new java.io.IOException("FLAC metadata truncated");
  }

  private int findFlacFrame(byte[] data, int start) {
    for (int index = Math.max(0, start); index + 8 < data.length; index++) {
      if ((data[index] & 0xff) != 0xff) continue;
      if ((data[index + 1] & 0xfc) != 0xf8) continue;
      if (flacHeaderLength(data, index) > 0) return index;
    }
    return -1;
  }

  private int flacHeaderLength(byte[] data, int offset) {
    if (offset + 8 >= data.length) return 0;
    if ((data[offset] & 0xff) != 0xff || (data[offset + 1] & 0xfc) != 0xf8) return 0;
    if ((data[offset + 3] & 0x01) != 0) return 0;
    int blockSizeBits = (data[offset + 2] & 0xf0) >>> 4;
    int sampleRateBits = data[offset + 2] & 0x0f;
    int channelBits = (data[offset + 3] & 0xf0) >>> 4;
    int sampleSizeBits = (data[offset + 3] & 0x0e) >>> 1;
    if (blockSizeBits == 0 || sampleRateBits == 15 || sampleSizeBits == 3 || channelBits > 10) {
      return 0;
    }
    int cursor = offset + 4;
    int lead = data[cursor] & 0xff;
    int extra;
    if ((lead & 0x80) == 0) extra = 0;
    else if ((lead & 0xe0) == 0xc0) extra = 1;
    else if ((lead & 0xf0) == 0xe0) extra = 2;
    else if ((lead & 0xf8) == 0xf0) extra = 3;
    else if ((lead & 0xfc) == 0xf8) extra = 4;
    else if ((lead & 0xfe) == 0xfc) extra = 5;
    else if (lead == 0xfe) extra = 6;
    else return 0;
    cursor += 1 + extra;
    if (blockSizeBits == 6) cursor += 1;
    else if (blockSizeBits == 7) cursor += 2;
    if (sampleRateBits == 12) cursor += 1;
    else if (sampleRateBits == 13 || sampleRateBits == 14) cursor += 2;
    if (cursor >= data.length) return 0;
    int crc = flacCrc8(data, offset, cursor - offset);
    if ((data[cursor] & 0xff) != crc) return 0;
    return cursor - offset + 1;
  }

  private int flacCrc8(byte[] data, int offset, int length) {
    int crc = 0;
    for (int index = 0; index < length; index++) {
      crc ^= data[offset + index] & 0xff;
      for (int bit = 0; bit < 8; bit++) {
        crc = (crc & 0x80) != 0 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
      }
    }
    return crc;
  }

  private long[] parseByteRange(String range, long virtualSize) {
    if (range == null || !range.startsWith("bytes=")) return null;
    String value = range.substring(6).split(",")[0].trim();
    int dash = value.indexOf('-');
    if (dash < 0) return null;
    try {
      String startText = value.substring(0, dash).trim();
      String endText = value.substring(dash + 1).trim();
      long start;
      long end;
      if (startText.isEmpty()) {
        long suffix = Long.parseLong(endText);
        start = Math.max(0, virtualSize - suffix);
        end = virtualSize - 1;
      } else {
        start = Long.parseLong(startText);
        end = endText.isEmpty() ? virtualSize - 1 : Math.min(virtualSize - 1, Long.parseLong(endText));
      }
      return start <= end && start < virtualSize ? new long[] { start, end } : null;
    } catch (NumberFormatException e) {
      return null;
    }
  }
  private void handleProxyRequest(Socket client) {
    String traceId = "no-trace";
    activeProxyClients.add(client);
    try {
      BufferedReader reader = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
      String firstLine = reader.readLine();
      if (firstLine == null) { client.close(); return; }
      String[] parts = firstLine.split(" ");
      String path = parts.length > 1 ? parts[1] : "/";
      String range = null;
      String headerLine;
      while ((headerLine = reader.readLine()) != null && !headerLine.isEmpty()) {
        int c = headerLine.indexOf(':');
        if (c > 0 && headerLine.substring(0, c).trim().toLowerCase().equals("range")) {
          range = headerLine.substring(c + 1).trim();
        }
      }
      String decodedUrl = null;
      double offsetSeconds = 0;
      double durationSeconds = 0;
      boolean seekSessionRequest = false;
      boolean tokenRelayRequest = false;
      boolean tokenRelayMissing = false;
      int q = path.indexOf('?');
      String requestPath = q >= 0 ? path.substring(0, q) : path;
      String[] pathSegments = requestPath.split("/");
      if (pathSegments.length >= 3 && pathSegments[1].equals("proxy")) {
        traceId = URLDecoder.decode(pathSegments[2], "UTF-8");
        seekSessionRequest = !traceId.equals("no-trace");
        if (pathSegments.length >= 5) {
          try { offsetSeconds = Double.parseDouble(URLDecoder.decode(pathSegments[3], "UTF-8")); } catch (NumberFormatException ignore) {}
          try { durationSeconds = Double.parseDouble(URLDecoder.decode(pathSegments[4], "UTF-8")); } catch (NumberFormatException ignore) {}
        }
      }
      if (pathSegments.length >= 3 && pathSegments[1].equals("s")) {
        String token = URLDecoder.decode(pathSegments[2], "UTF-8");
        traceId = "relay-" + token.substring(0, Math.min(8, token.length()));
        ProxyRelay relay = proxyRelays.get(token);
        if (relay == null) {
          tokenRelayMissing = true;
          Log.w("UtilsModule", "[XiaoAIProxy][" + traceId + "] relay_miss（token 过期或未登记）");
        } else {
          tokenRelayRequest = true;
          seekSessionRequest = false;
          decodedUrl = relay.url;
          offsetSeconds = relay.offsetSeconds;
          durationSeconds = relay.durationSeconds;
          Log.i("UtilsModule", "[XiaoAIProxy][" + traceId + "] relay_hit offset=" + offsetSeconds
              + " duration=" + durationSeconds + " range=" + range);
        }
      }
      if (q >= 0) {
        String query = path.substring(q + 1);
        for (String kv : query.split("&")) {
          int eq = kv.indexOf('=');
          if (eq <= 0) continue;
          String key = kv.substring(0, eq);
          String value = URLDecoder.decode(kv.substring(eq + 1), "UTF-8");
          if (key.equals("url")) decodedUrl = value;
          else if (key.equals("traceId") && traceId.equals("no-trace")) traceId = value;
          else if (key.equals("offsetSeconds") && offsetSeconds == 0) try { offsetSeconds = Double.parseDouble(value); } catch (NumberFormatException ignore) {}
          else if (key.equals("durationSeconds") && durationSeconds == 0) try { durationSeconds = Double.parseDouble(value); } catch (NumberFormatException ignore) {}
        }
      }
      if (!tokenRelayRequest) {
        seekSessionRequest = seekSessionRequest || (offsetSeconds > 0 && durationSeconds > 0 && !traceId.equals("no-trace"));
      }
      Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] raw request path=" + requestPath + " target=" + offsetSeconds + " duration=" + durationSeconds);
      OutputStream out = client.getOutputStream();
      if (path.equals("/__health")) {
        writeProxyResponseHead(out, 200, "text/plain", 2, null);
        out.write("ok".getBytes(StandardCharsets.UTF_8));
        out.flush();
        client.close();
        return;
      }
      if (tokenRelayMissing) {
        writeProxyResponseHead(out, 404, "text/plain", 9, null);
        out.write("not found".getBytes(StandardCharsets.UTF_8));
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
      if (seekSessionRequest && !activeProxySessionId.isEmpty() && !activeProxySessionId.equals(traceId)) {
        Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] rejected stale proxy session; active=" + activeProxySessionId);
        emitXiaoaiSeekLog(traceId, "stale-session-rejected", "activeSession=" + activeProxySessionId);
        writeProxyResponseHead(out, 410, "text/plain", 5, null);
        out.write("stale".getBytes(StandardCharsets.UTF_8));
        out.flush();
        client.close();
        return;
      }
      if (isLocalFileTarget(decodedUrl)) {
        Log.i("UtilsModule", "[XiaoAIProxy][" + traceId + "] serve_local range=" + range
            + " target=" + offsetSeconds + " duration=" + durationSeconds);
        emitXiaoaiSeekLog(traceId, "serve-local", "offset=" + offsetSeconds + " range=" + range);
        try {
          serveLocalFile(out, decodedUrl, range, offsetSeconds, durationSeconds, traceId);
        } catch (Exception localError) {
          Log.e("UtilsModule", "[XiaoAIProxy][" + traceId + "] local serve failed: " + localError.getMessage());
          emitXiaoaiSeekLog(traceId, "local-serve-failed", String.valueOf(localError.getMessage()));
          try {
            writeProxyResponseHead(out, 502, "text/plain", 12, null);
            out.write("local failed".getBytes(StandardCharsets.UTF_8));
            out.flush();
          } catch (Exception ignore) {}
        }
        client.close();
        return;
      }
      Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] speaker request received range=" + range + " target=" + offsetSeconds + " duration=" + durationSeconds);
      emitXiaoaiSeekLog(traceId, "speaker-request", "range=" + range + " target=" + offsetSeconds + " duration=" + durationSeconds);
      long sourceOffset = 0;
      long sourceSize = 0;
      if (offsetSeconds > 0 && durationSeconds > 0) {
        ProxySeekInfo seek = locateMp3Offset(decodedUrl, offsetSeconds, durationSeconds, traceId);
        sourceOffset = seek.offset;
        sourceSize = seek.size;
      }
      long virtualSize = sourceSize > 0 ? sourceSize - sourceOffset : 0;
      long[] requested = virtualSize > 0 ? parseByteRange(range, virtualSize) : null;
      Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] upstream mapping sourceOffset=" + sourceOffset + " virtualSize=" + virtualSize + " speakerRange=" + range);
      emitXiaoaiSeekLog(traceId, "upstream-mapping", "sourceOffset=" + sourceOffset + " virtualSize=" + virtualSize + " speakerRange=" + range);
      HttpURLConnection conn = (HttpURLConnection) new URL(decodedUrl).openConnection();
      conn.setInstanceFollowRedirects(true);
      conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36");
      String referer = proxyRefererFor(decodedUrl);
      if (referer != null) conn.setRequestProperty("Referer", referer);
      if (sourceOffset > 0) {
        long virtualStart = requested == null ? 0 : requested[0];
        String upstreamEnd = requested == null ? "" : String.valueOf(sourceOffset + requested[1]);
        conn.setRequestProperty("Range", "bytes=" + (sourceOffset + virtualStart) + "-" + upstreamEnd);
      } else if (range != null && !range.isEmpty()) {
        conn.setRequestProperty("Range", range);
      }
      int code = conn.getResponseCode();
      if (sourceOffset > 0 && code != 206) {
        writeProxyResponseHead(out, 502, "text/plain", -1, null);
        out.write("upstream does not support byte ranges".getBytes(StandardCharsets.UTF_8));
        out.flush();
        client.close();
        conn.disconnect();
        return;
      }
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
      int responseCode = code;
      if (sourceOffset > 0) {
        long virtualStart = requested == null ? 0 : requested[0];
        long virtualEnd = contentLength > 0 ? virtualStart + contentLength - 1 : virtualSize - 1;
        contentRange = "bytes " + virtualStart + "-" + Math.min(virtualEnd, virtualSize - 1) + "/" + virtualSize;
        responseCode = 206;
      }
      InputStream in = conn.getInputStream();
      writeProxyResponseHead(out, responseCode, contentType, contentLength, contentRange);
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
      Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] stream complete responseCode=" + responseCode + " bytes=" + total + " contentRange=" + contentRange);
      emitXiaoaiSeekLog(traceId, "stream-complete", "responseCode=" + responseCode + " bytes=" + total + " contentRange=" + contentRange);
    } catch (Exception e) {
      Log.e("UtilsModule", "[XiaoAISeek][" + traceId + "] proxy failure: " + e.getMessage(), e);
      emitXiaoaiSeekLog(traceId, "native-failure", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
      try { client.close(); } catch (Exception ignore) {}
    } finally {
      activeProxyClients.remove(client);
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
    activeProxySessionId = "";
    synchronized (activeProxyClients) {
      for (Socket socket : new ArrayList<>(activeProxyClients)) {
        try { socket.close(); } catch (Exception ignore) {}
      }
      activeProxyClients.clear();
    }
    try {
      if (proxyServerSocket != null) proxyServerSocket.close();
    } catch (Exception ignore) {}
    proxyServerSocket = null;
    promise.resolve(null);
  }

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

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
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
  public void getBottomInsetPx(Promise promise) {
    try {
      Activity currentActivity = reactContext.getCurrentActivity();
      if (currentActivity == null) {
        promise.resolve(0);
        return;
      }
      // 非沉浸式时系统已自动避让，再补偿会重复抬高底部
      int bottom = immersiveFullscreen ? resolveBottomInsetPx(currentActivity) : 0;
      lastReportedBottomInsetPx = Math.max(bottom, 0);
      promise.resolve(lastReportedBottomInsetPx);
    } catch (Throwable e) {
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

  /**
   * 读取当前显示环境，供 JS 判断车机/外屏/大屏场景。
   *
   * 普通手机不会命中任何条件：UiMode 为 normal、无 presentation 外屏、
   * smallestScreenWidthDp 通常远小于 600。车机投屏时系统通常会创建带
   * FLAG_PRESENTATION 的显示（Miracast / 桌面模式 / 厂商投屏均如此），
   * 或把 UiMode 切换为 CAR/DESK；Android Automotive 设备则带有
   * FEATURE_AUTOMOTIVE。以上任一情况都视为需要自动横屏的环境。
   */
  /**
   * 读取当前显示环境，供 JS 判断车机 / 投屏 / 外屏 / 大屏场景。
   *
   * 参考 26.09.20 的自动识别逻辑：以 UiModeManager.getCurrentModeType() 的
   * UI_MODE_TYPE_CAR(3) 为首要信号；同时兼容厂商投屏（vivo JoviInCar / 百度
   * CarLife）只改 Configuration.uiMode、只创建 virtual display 或只发
   * ENTER_CAR_MODE 广播、只把 Activity 强制横屏的情况。
   */
  @ReactMethod
  public void getDisplayEnvironment(Promise promise) {
    int uiMode = Configuration.UI_MODE_TYPE_NORMAL;
    boolean carMode = false;
    boolean deskMode = false;
    boolean automotive = false;
    boolean externalDisplay = false;
    boolean extraDisplay = false;
    boolean systemLandscape = false;
    boolean largeScreen = false;
    int currentDisplayId = Display.DEFAULT_DISPLAY;
    boolean onExternalDisplay = false;
    int smallestScreenWidthDp = 0;
    int widthDp = 0;
    int heightDp = 0;
    int displayCount = 0;
    // USB 数据线连接：JoviInCar / 百度 CarLife 走 USB 投屏，手机端通常作为
    // USB accessory（AOA）或 USB device 接入。这是「车机侧连接」最稳定的
    // 物理信号——镜像投屏下 UiMode / 外屏 / 方向都可能不变，但 USB 一定连着。
    // 用它是为了让「车机桌面点击图标拉起 APP」也能稳定进入车机模式。
    boolean usbConnected = false;
    boolean usbPlugged = false;

    try {
      UsbManager usbManager =
          (UsbManager) reactContext.getSystemService(Context.USB_SERVICE);
      if (usbManager != null) {
        UsbAccessory[] accessories = usbManager.getAccessoryList();
        if (accessories != null && accessories.length > 0) usbConnected = true;
        java.util.HashMap<String, UsbDevice> devices = usbManager.getDeviceList();
        if (devices != null && !devices.isEmpty()) usbConnected = true;
      }
    } catch (Throwable ignored) {
      usbConnected = false;
    }
    // 部分机型投屏时手机处于 MTP/充电态，accessory/device 列表为空；
    // 电池广播的 PLUGGED_USB 作为补充判据（仅用于诊断与重新武装，不单独进入）。
    try {
      android.content.IntentFilter batteryFilter =
          new android.content.IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED);
      android.content.Intent battery =
          reactContext.registerReceiver(null, batteryFilter);
      if (battery != null) {
        int plugged = battery.getIntExtra(android.os.BatteryManager.EXTRA_PLUGGED, 0);
        usbPlugged = plugged == android.os.BatteryManager.BATTERY_PLUGGED_USB;
      }
    } catch (Throwable ignored) {
      usbPlugged = false;
    }
    // 查询式检测在 MTP 投屏下可能读空；并入此前由广播持久化的连接记录，
    // 让「车机桌面点击拉起」也能拿到稳定的 USB 连接事实。
    boolean usbPersisted = isCarUsbConnectedPersisted();
    if (usbPersisted) usbConnected = true;

    // APP 自身窗口所在屏：从手机桌面点图标时是默认屏，从车机桌面点图标
    // 拉起时系统可能把窗口直接放到外接屏，这是一个明确的车机侧发起信号。
    try {
      Activity currentActivity = reactContext.getCurrentActivity();
      if (currentActivity != null) {
        View decorView = currentActivity.getWindow().getDecorView();
        Display currentDisplay = decorView.getDisplay();
        if (currentDisplay != null) {
          currentDisplayId = currentDisplay.getDisplayId();
          onExternalDisplay = currentDisplayId != Display.DEFAULT_DISPLAY;
        }
      }
    } catch (Throwable ignored) {
      // 窗口尚未 attach 时拿不到 display，退化为下面的系统级信号判断
    }

    try {
      UiModeManager uiModeManager =
          (UiModeManager) reactContext.getSystemService(Context.UI_MODE_SERVICE);
      if (uiModeManager != null) uiMode = uiModeManager.getCurrentModeType();
      carMode = uiMode == Configuration.UI_MODE_TYPE_CAR;
      deskMode = uiMode == Configuration.UI_MODE_TYPE_DESK;

      Configuration configuration = reactContext.getResources().getConfiguration();
      int configUiModeType = configuration.uiMode & Configuration.UI_MODE_TYPE_MASK;
      // 部分厂商投屏只改 Configuration，不切换 UiModeManager。
      if (configUiModeType == Configuration.UI_MODE_TYPE_CAR) carMode = true;
      if (configUiModeType == Configuration.UI_MODE_TYPE_DESK) deskMode = true;
      systemLandscape = configuration.orientation == Configuration.ORIENTATION_LANDSCAPE;
      smallestScreenWidthDp = configuration.smallestScreenWidthDp;
      widthDp = configuration.screenWidthDp;
      heightDp = configuration.screenHeightDp;
      largeScreen = smallestScreenWidthDp >= 600;

      try {
        automotive = reactContext.getPackageManager()
            .hasSystemFeature(PackageManager.FEATURE_AUTOMOTIVE);
      } catch (Throwable ignored) {
        automotive = false;
      }

      DisplayManager dm =
          (DisplayManager) reactContext.getSystemService(Context.DISPLAY_SERVICE);
      if (dm != null) {
        Display[] displays = dm.getDisplays();
        displayCount = displays.length;
        for (Display display : displays) {
          if (display == null || display.getDisplayId() == Display.DEFAULT_DISPLAY) continue;
          if (!display.isValid()) continue;
          // 镜像投屏常创建不带 FLAG_PRESENTATION 的 virtual display。
          extraDisplay = true;
          boolean presentation = (display.getFlags() & Display.FLAG_PRESENTATION) != 0;
          boolean typeHit = false;
          try {
            Object typeValue = Display.class.getMethod("getType").invoke(display);
            Object externalConst = Display.class.getField("TYPE_EXTERNAL").get(null);
            Object wifiConst = Display.class.getField("TYPE_WIFI").get(null);
            if (typeValue instanceof Number && externalConst instanceof Number && wifiConst instanceof Number) {
              int type = ((Number) typeValue).intValue();
              typeHit = type == ((Number) externalConst).intValue()
                  || type == ((Number) wifiConst).intValue();
            }
          } catch (Throwable ignore) {
            // 隐藏 API 不可用时退化为公开的 FLAG_PRESENTATION 判断。
            typeHit = false;
          }
          if (presentation || typeHit) externalDisplay = true;
        }
      }
    } catch (Throwable t) {
      Log.w("UtilsModule", "getDisplayEnvironment failed", t);
    }

    WritableMap environment = Arguments.createMap();
    environment.putInt("uiMode", uiMode);
    environment.putBoolean("carMode", carMode);
    environment.putBoolean("deskMode", deskMode);
    environment.putBoolean("automotive", automotive);
    environment.putBoolean("externalDisplay", externalDisplay);
    environment.putBoolean("extraDisplay", extraDisplay);
    environment.putBoolean("systemLandscape", systemLandscape);
    environment.putBoolean("largeScreen", largeScreen);
    environment.putInt("currentDisplayId", currentDisplayId);
    environment.putBoolean("onExternalDisplay", onExternalDisplay);
    environment.putInt("displayCount", displayCount);
    environment.putBoolean("usbConnected", usbConnected);
    environment.putBoolean("usbPlugged", usbPlugged);
    environment.putBoolean("usbPersisted", usbPersisted);
    environment.putInt("smallestScreenWidthDp", smallestScreenWidthDp);
    environment.putInt("widthDp", widthDp);
    environment.putInt("heightDp", heightDp);
    Log.i(TAG_CAR_MODE, "[CarModeCast] env uiMode=" + uiMode
        + " car=" + carMode + " desk=" + deskMode + " automotive=" + automotive
        + " externalDisplay=" + externalDisplay + " extraDisplay=" + extraDisplay
        + " systemLandscape=" + systemLandscape + " largeScreen=" + largeScreen
        + " currentDisplayId=" + currentDisplayId + " onExternalDisplay=" + onExternalDisplay
        + " displayCount=" + displayCount + " usbConnected=" + usbConnected
        + " usbPlugged=" + usbPlugged + " usbPersisted=" + usbPersisted
        + " swDp=" + smallestScreenWidthDp + " wDp=" + widthDp + " hDp=" + heightDp);
    promise.resolve(environment);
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

