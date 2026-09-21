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
import android.content.SharedPreferences;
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

import com.lxwalnut.music.mobile.XiaoAiForegroundService;

public class UtilsModule extends ReactContextBaseJavaModule {
  private static volatile boolean navigationBarHidden = false;
  private static volatile boolean statusBarHidden = false;
  /** 最近一次上报给 JS 的底部安全区域高度（px），用于去重 */
  private static volatile int lastReportedBottomInsetPx = -1;
  /** 静态方法（applySystemBarsHidden）需要向 JS 发事件，保留一份实例引用 */
  private static volatile UtilsModule instance;

  /**
   * 「本机最后一次实测到的真实小白条占位高度」缓存（px），持久化到 SharedPreferences。
   *
   * ⚠️ 为什么需要它（2026-09-20）：
   *   `getInsetsIgnoringVisibility` 只覆盖「小白条存在、但被沉浸式隐藏」——隐藏时它仍返回占位高度。
   *   但当用户在**系统设置里关闭手势提示条**（MIUI/HyperOS「隐藏手势提示条」等）时，
   *   系统认为导航栏根本不存在，insets 恒为 0 → 之前直接返回 0 → 底部播放条贴屏。
   *   此时系统不再提供任何占位高度来源（资源 `navigation_bar_height` 是三键旧值，本机 153px ≠ 真实 52px，
   *   绝不能用），只能用本机历史实测值兜底。
   */
  private static final String INSET_PREF_NAME = "lx_bottom_inset_cache";
  private static final String INSET_PREF_KEY = "last_inset_px";
  private static volatile int cachedBottomInsetPx = -1; // -1 = 尚未从磁盘读过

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
    if (px <= 0 || px == cachedBottomInsetPx) return;
    cachedBottomInsetPx = px;
    try {
      SharedPreferences sp = context.getSharedPreferences(INSET_PREF_NAME, Context.MODE_PRIVATE);
      sp.edit().putInt(INSET_PREF_KEY, px).apply();
    } catch (Throwable ignored) {
    }
  }

  /**
   * 从未观测到过小白条高度（全新安装 + 系统层已关闭小白条）时的最后兜底。
   * 手势提示条在各机型上约 16dp（本机实测 52px @ density 3.25 = 16dp），按屏幕密度换算，不读资源。
   */
  private static int getFallbackInsetPx(Activity activity) {
    try {
      return Math.round(android.util.TypedValue.applyDimension(
        android.util.TypedValue.COMPLEX_UNIT_DIP, 16f, activity.getResources().getDisplayMetrics()));
    } catch (Throwable ignored) {
      return 0;
    }
  }

  /**
   * 旧系统（API < 30）专用的导航栏高度兜底：读系统资源 `navigation_bar_height`。
   *
   * ⚠️ 只在 API < 30 用，**绝不在 API ≥ 30 用**（2026-09-18 实测）：
   *   本机 Android 16 手势导航下该资源 = 47.2dp = 153px，而真实小白条只有 52px —— 差 101px。
   *   但 API < 30 的老设备绝大多数是**三键导航**，此时该资源值恰恰是准确的（153px 对三键机正是对的）。
   *   并且 `WindowInsetsCompat.getInsetsIgnoringVisibility` 在 API ≤ 29 官方文档明说是
   *   「approximation」（近似）—— 隐藏导航栏时不可靠，所以老系统才需要这层资源兜底。
   */
  private static int getNavigationBarHeightFromResources(Activity activity) {
    try {
      android.content.res.Resources res = activity.getResources();
      int id = res.getIdentifier("navigation_bar_height", "dimen", "android");
      if (id > 0) return res.getDimensionPixelSize(id);
    } catch (Throwable ignored) {
    }
    return 0;
  }

  /**
   * 解析底部安全区域高度（px）。
   *
   * ✅ 方案（2026-09-18 真机探针实测后定稿，先后推翻三版写法）：
   *   唯一正确来源 = **`getInsetsIgnoringVisibility(navigationBars | tappableElement).bottom`**。
   *
   * 实测数据（MIUI 手势导航，1220x2712 @520dpi，本机 `navigation_bar_height` 资源 = 153px 但
   * 实际小白条仅 52px —— 所以**绝不能用资源兜底**，那会多留 101px 空白，比贴屏更糟）：
   *   ┌─────────┬──────────────────────────┬────────────────────────────────────────┐
   *   │ 状态    │ getInsets().bottom       │ getInsetsIgnoringVisibility().bottom   │
   *   ├─────────┼──────────────────────────┼────────────────────────────────────────┤
   *   │ 显示    │ 52                       │ 52                                     │
   *   │ 隐藏    │ 0   ← 之前误信此值→贴屏   │ **52**  ← 正解，隐藏时仍给出真实占位    │
   *   └─────────┴──────────────────────────┴────────────────────────────────────────┘
   *   横屏（ROTATION_90 / 270）实测同样恒为 52，与竖屏一致 → 横竖屏统一口径，无需分方向处理。
   *
   * 跨系统/跨版本适配（重要，勿删）：
   *   · **Android 11+（API ≥ 30，任意 OEM：AOSP/Pixel/MIUI/HyperOS/ColorOS/OneUI/EMUI…）**：
   *     走平台 `WindowInsets.getInsetsIgnoringVisibility`。这是 AOSP 平台 API 契约
   *     —— 官方明文「This value does not change based on the visibility state of those elements」，
   *     即隐藏系统栏时仍返回其占位高度，**各 ROM 都保证该语义**，故跨系统成立。
   *     ⚠️ 但它只覆盖「导航栏存在、被隐藏」；**系统设置里关闭手势提示条**（如 MIUI「隐藏手势提示条」）
   *     时导航栏对系统已不存在，insets 恒为 0 → 此时依次用「本机历史实测值（SharedPreferences 持久化，
   *     见 saveCachedBottomInsetPx）」「16dp 手势条约值」兜底，保证始终保留安全距离。
   *   · **Android 10 及以下（API ≤ 29）**：平台无该 API，只能走 AndroidX 兼容实现；官方文档明说
   *     API ≤ 29 的返回值是「approximation（近似）」，隐藏导航栏时不可靠 → **此分支额外与系统资源
   *     `navigation_bar_height` 取较大者兜底**（老设备多为三键导航，该资源此时恰好准确）。
   *
   * 历史错误（勿重蹈）：
   *   ① 用 `isNavigationBarVisible()⇒0`：ROM 隐藏小白条时仍把小白条画在屏上 → 贴屏。
   *   ② 用 `max(getInsets, getInsetsIgnoringVisibility)`：看似保险，其实 `getInsets`=0 无害，
   *      真正的坑是**下面第 ③ 条的资源兜底**把它一起放大。
   *   ③ **在 API ≥ 30 用手势导航机型的资源兜底**：本机该资源 = 153px（三键时代旧值），
   *      与实际 52px 严重不符 → 底部多留 ~101px 巨大空白。（资源兜底现已**限定 API ≤ 29**，见上。）
   *   insets 对象完全拿不到（窗口未挂载等）时返回 0，交给 JS 侧重试自愈。
   */
  private static int resolveBottomInsetPx(Activity activity) {
    Window window = activity.getWindow();
    View decorView = window.getDecorView();
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      // 1) Android 11+：平台 WindowInsets「忽略可见性」值 —— 隐藏小白条时仍给出真实占位高度，
      //    这是 AOSP 契约，各 OEM 一致；**此分支绝不用资源兜底**（手势导航资源值是三键旧值）。
      android.view.WindowInsets windowInsets = decorView.getRootWindowInsets();
      if (windowInsets != null) {
        int navTypes = android.view.WindowInsets.Type.navigationBars()
          | android.view.WindowInsets.Type.tappableElement();
        int inset = Math.max(windowInsets.getInsetsIgnoringVisibility(navTypes).bottom, 0);
        if (inset > 0) {
          saveCachedBottomInsetPx(activity, inset);
          return inset;
        }
        // 系统层关闭小白条（如 MIUI「隐藏手势提示条」）：导航栏对系统已不存在，insets 恒为 0。
        // 需求仍是「始终保留小白条安全距离」→ 依次用本机历史实测值 / 16dp 手势条约值兜底。
        int cached = Math.max(readCachedBottomInsetPx(activity), 0);
        return cached > 0 ? cached : getFallbackInsetPx(activity);
      }
      return 0; // 窗口未挂载完，交 JS 重试
    }
    // 2) Android 10 及以下：androidx 兼容实现（官方标注为近似）+ 系统资源兜底取较大者。
    int compatBottom = 0;
    WindowInsetsCompat compat = ViewCompat.getRootWindowInsets(decorView);
    if (compat != null) {
      int navTypes = WindowInsetsCompat.Type.navigationBars()
        | WindowInsetsCompat.Type.tappableElement();
      compatBottom = compat.getInsetsIgnoringVisibility(navTypes).bottom;
    }
    // 老设备多为三键导航，navigation_bar_height 此时是准确的；与近似值取大者更稳。
    int resource = getNavigationBarHeightFromResources(activity);
    return Math.max(Math.max(compatBottom, 0), Math.max(resource, 0));
  }

  /** 重新解析并上报底部安全区域（数值未变化时不重复上报） */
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
      // ── Activity 窗口 ──
      applyToWindow(activity.getWindow(), activity);

      // ── 其他窗口（React Native Modal / Dialog 等独立窗口）──
      // React Native 的 <Modal> 会创建独立的 Dialog 窗口，其 DecorView 不在 Activity 视图树内，
      // 因此上面的 setSystemUiVisibility / WindowInsetsController 只作用于 Activity 窗口，
      // Dialog 窗口仍使用默认的导航栏样式（白色背景 + 可见）。
      // 通过 WindowManagerGlobal.mViews（所有已添加到 WindowManager 的 DecorView 列表），
      // 找到非 Activity 的 DecorView 并同步应用相同的系统栏设置。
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
          // 跳过 Activity 自身的 DecorView（已处理）
          if (v == activity.getWindow().getDecorView()) continue;
          applyToDialogDecorView(v, activity);
        }
      } catch (Throwable t) {
        Log.w("UtilsModule", "applySystemBarsHidden: failed to iterate windows", t);
      }

      // 系统栏显隐会改变底部安全区域，稍等 insets 派发完成后主动上报给 JS，
      // 否则播放条 / 浮动栏的底部留白要等到下次尺寸变化才更新。
      activity.getWindow().getDecorView().postDelayed(() -> notifyBottomInsetChanged(activity), 150);
    });
  }

  /** 对单个窗口（Activity 窗口）应用系统栏设置 */
  private static void applyToWindow(Window window, Activity activity) {
    View decorView = window.getDecorView();
    WindowCompat.setDecorFitsSystemWindows(window, false);
    boolean immersive = navigationBarHidden || statusBarHidden;
    int windowBackground = immersive ? android.graphics.Color.BLACK : android.graphics.Color.TRANSPARENT;
    decorView.setBackgroundColor(windowBackground);
    View contentView = window.findViewById(android.R.id.content);
    if (contentView != null) contentView.setBackgroundColor(windowBackground);
    window.clearFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
    window.setNavigationBarColor(
      navigationBarHidden ? android.graphics.Color.BLACK : android.graphics.Color.TRANSPARENT
    );
    int layoutFlags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
      | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
      | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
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

  /** 对 Dialog / Modal 的 DecorView 应用相同的系统栏设置 */
  private static void applyToDialogDecorView(View decorView, Activity activity) {
    try {
      // systemUiVisibility 在所有 API 级别都有效，作为主路径 + 兜底
      int layoutFlags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
      if (navigationBarHidden || statusBarHidden) {
        layoutFlags |= View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
      }
      if (navigationBarHidden) layoutFlags |= View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
      if (statusBarHidden) layoutFlags |= View.SYSTEM_UI_FLAG_FULLSCREEN;
      decorView.setSystemUiVisibility(layoutFlags);
      // API 30+ 同时用 WindowInsetsController 确保生效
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

  // ===================== 本地音频代理（小爱音箱中转 QQ 等防盗链直链） =====================
  // 音箱的 player_play_url 只能让音箱自己去拉 URL；QQ 音乐直链做了 vkey/IP 绑定，音箱拉不动。
  // 手机起一个本地 HTTP server，收到音箱的 GET /proxy?url=<encoded> 后，用本机网络把真实直链
  // 流式拉取并转发给音箱，绕过 QQ 的防盗链绑定。仅 Android 实现（iOS 端待补）。
  private static ServerSocket proxyServerSocket = null;
  private static volatile boolean proxyRunning = false;
  private static final Object proxyLock = new Object();
  private static volatile boolean proxyStarting = false;
  private static final Set<Socket> activeProxyClients = Collections.synchronizedSet(new HashSet<>());
  private static volatile String activeProxySessionId = "";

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
      // 读取请求头，捕获音箱发来的 Range（流式/拖动进度）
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
      seekSessionRequest = seekSessionRequest || (offsetSeconds > 0 && durationSeconds > 0 && !traceId.equals("no-trace"));
      Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] raw request path=" + requestPath + " target=" + offsetSeconds + " duration=" + durationSeconds);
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
      if (seekSessionRequest && !activeProxySessionId.isEmpty() && !activeProxySessionId.equals(traceId)) {
        Log.i("UtilsModule", "[XiaoAISeek][" + traceId + "] rejected stale proxy session; active=" + activeProxySessionId);
        emitXiaoaiSeekLog(traceId, "stale-session-rejected", "activeSession=" + activeProxySessionId);
        writeProxyResponseHead(out, 410, "text/plain", 5, null);
        out.write("stale".getBytes(StandardCharsets.UTF_8));
        out.flush();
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

  /**
   * 获取底部系统栏（三键导航条 / 手势提示条）的高度（px）。
   * 应用开启了 edge-to-edge（setDecorFitsSystemWindows(false)），窗口会铺到系统栏下方，
   * 因此底部悬浮控件（如播放条）需要自行让出这段高度，否则会被三键导航遮挡。
   *
   * ⚠️ **即使系统栏被用户隐藏（沉浸式 / 「隐藏小白条」开关），也照常返回该机型导航栏的占位高度**
   * （需求：始终保留小白条安全距离）。详见 `resolveBottomInsetPx` 的注释。
   */
  @ReactMethod
  public void getBottomInsetPx(Promise promise) {
    try {
      Activity currentActivity = reactContext.getCurrentActivity();
      if (currentActivity == null) {
        promise.resolve(0);
        return;
      }
      int bottom = resolveBottomInsetPx(currentActivity);
      // 解析内部用 getInsetsIgnoringVisibility：隐藏小白条（沉浸式）时 getInsets 会变 0，
      // 但 ignoringVisibility 仍给出该机型的真实占位高度（本机实测恒为 52px），故横竖屏一致。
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

