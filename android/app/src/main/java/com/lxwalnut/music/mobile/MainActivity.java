package com.lxwalnut.music.mobile;

import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;
import com.reactnativenavigation.NavigationActivity;

import java.util.Arrays;

public class MainActivity extends NavigationActivity {
    private void applyStartupBackground() {
        SharedPreferences preferences = getSharedPreferences("lx_startup_theme", MODE_PRIVATE);
        String mode = preferences.getString("mode", "system");
        boolean dark = "dark".equals(mode)
            || ("system".equals(mode)
                && (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                    == android.content.res.Configuration.UI_MODE_NIGHT_YES);
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.parseColor(dark ? "#000000" : "#F5F5F5")));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        applyStartupBackground();
        Intent intent = normalizeSharedFileIntent(getIntent());
        if (intent != null) setIntent(intent);
        super.onCreate(savedInstanceState);
        setupEdgeToEdge();
    }
    @Override
    protected void onResume() {
        super.onResume();
        android.util.Log.i("LX_LIFECYCLE", "MainActivity onResume task=" + getTaskId());
        emitDisplayEnvironmentResume();
    }

    @Override
    protected void onPause() {
        android.util.Log.i("LX_LIFECYCLE", "MainActivity onPause task=" + getTaskId());
        super.onPause();
    }
    @Override
    public void onUserLeaveHint() {
        android.util.Log.i("LX_LIFECYCLE", "MainActivity onUserLeaveHint task=" + getTaskId());
        super.onUserLeaveHint();
    }

    @Override
    protected void onStop() {
        android.util.Log.i("LX_LIFECYCLE", "MainActivity onStop task=" + getTaskId() + " isFinishing=" + isFinishing());
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        android.util.Log.e("LX_LIFECYCLE", "MainActivity onDestroy task=" + getTaskId() + " isFinishing=" + isFinishing() + " changingConfig=" + isChangingConfigurations());
        super.onDestroy();
    }

    @Override
    protected void onStart() {
        super.onStart();
        pushShortcuts();
    }

    @Override
    public void onNewIntent(Intent intent) {
        intent = normalizeSharedFileIntent(intent);
        super.onNewIntent(intent);
        setIntent(intent);
        forwardIntentToReactNative(intent);
        emitDisplayEnvironmentResume();
    }

    private void emitDisplayEnvironmentResume() {
        try {
            MainApplication app = (MainApplication) getApplication();
            com.facebook.react.bridge.ReactContext context = app.getReactNativeHost()
                .getReactInstanceManager().getCurrentReactContext();
            if (context == null) return;
            WritableMap params = Arguments.createMap();
            params.putString("reason", "activity_resume");
            params.putDouble("timestamp", System.currentTimeMillis());
            context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                .emit("display-environment-changed", params);
        } catch (RuntimeException e) {
            android.util.Log.w("LX_LIFECYCLE", "Unable to notify display resume", e);
        }
    }

    private void setupEdgeToEdge() {
        Window window = getWindow();
        String tag = "LX_CUTOUT";

        // Allow content to extend into cutout area (notch) on short edges
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
            android.util.Log.i(tag, "CutoutMode set to SHORT_EDGES (API " + Build.VERSION.SDK_INT + ")");
        }

        // Enable edge-to-edge: content draws behind system bars
        WindowCompat.setDecorFitsSystemWindows(window, false);
        android.util.Log.i(tag, "setDecorFitsSystemWindows(false)");

        // Keep the gesture navigation area transparent so only the system pill is visible.
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(0x00000000);
        window.setNavigationBarColor(0x00000000);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
            window.setNavigationBarDividerColor(0x00000000);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowCompat.getInsetsController(window, window.getDecorView()).setAppearanceLightNavigationBars(false);
        }
        android.util.Log.i(tag, "Status/nav bar transparent; nav contrast disabled");

        // Log window dimensions
        android.util.DisplayMetrics dm = new android.util.DisplayMetrics();
        window.getWindowManager().getDefaultDisplay().getMetrics(dm);
        android.util.Log.i(tag, "Window size: " + dm.widthPixels + "x" + dm.heightPixels + " density=" + dm.density);

        // Log cutout info
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            android.graphics.Rect cutoutBounds = window.getDecorView().getRootWindowInsets() != null
                ? window.getDecorView().getRootWindowInsets().getDisplayCutout() != null
                    ? null : null : null;
            // Use reflection-free approach
            android.view.DisplayCutout cutout = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.view.WindowInsets insets = window.getDecorView().getRootWindowInsets();
                if (insets != null) {
                    cutout = insets.getDisplayCutout();
                }
            }
            if (cutout != null) {
                android.util.Log.i(tag, "Cutout safe insets: top=" + cutout.getSafeInsetTop()
                    + " left=" + cutout.getSafeInsetLeft()
                    + " right=" + cutout.getSafeInsetRight()
                    + " bottom=" + cutout.getSafeInsetBottom());
            } else {
                android.util.Log.w(tag, "Cutout is null (API " + Build.VERSION.SDK_INT + ")");
            }
        }

        // Intercept window insets on the content frame to prevent react-native-navigation
        // ComponentLayout (extends CoordinatorLayout) from adding padding for cutout/system bars
        View contentView = window.findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, insets) -> {
                android.util.Log.i(tag, "ContentFrame onApplyWindowInsets - consumed");
                // Don't apply padding, just consume insets
                // This prevents ComponentLayout from reading insets and adding padding
                return WindowInsetsCompat.CONSUMED;
            });
            android.util.Log.i(tag, "Insets listener set on contentFrame");
        }
    }

    @SuppressWarnings("deprecation")
    private Intent normalizeSharedFileIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return intent;

        Uri uri = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
            : intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0) {
            uri = intent.getClipData().getItemAt(0).getUri();
        }
        if (uri != null) {
            intent.setAction(Intent.ACTION_VIEW);
            intent.setData(uri);
        }
        return intent;
    }

    private void forwardIntentToReactNative(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        String url = intent.getData().toString();
        if (url == null || url.isEmpty()) return;

        try {
            MainApplication app = (MainApplication) getApplication();
            app.getReactNativeHost()
                .getReactInstanceManager()
                .getCurrentReactContext()
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                .emit("url", url);
        } catch (Exception e) {
            // React context not ready yet, will be handled by getInitialURL
        }
    }

    private void pushShortcuts() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) return;

        ShortcutManager shortcutManager = getSystemService(ShortcutManager.class);
        if (shortcutManager == null) return;

        Intent recognitionIntent = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("lxmusic://recognition"), this, MainActivity.class);
        recognitionIntent.putExtra("shortcut_id", "recognition");

        Intent settingIntent = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("lxmusic://nav?target=setting"), this, MainActivity.class);
        settingIntent.putExtra("shortcut_id", "setting");

        ShortcutInfo recognitionShortcut = new ShortcutInfo.Builder(this, "recognition")
                .setShortLabel("识曲")
                .setLongLabel("听歌识曲")
                .setIcon(Icon.createWithResource(this, R.drawable.ic_shortcut_recognition))
                .setIntent(recognitionIntent)
                .build();

        ShortcutInfo settingShortcut = new ShortcutInfo.Builder(this, "setting")
                .setShortLabel("设置")
                .setLongLabel("打开设置")
                .setIcon(Icon.createWithResource(this, R.drawable.ic_shortcut_setting))
                .setIntent(settingIntent)
                .build();

        shortcutManager.setDynamicShortcuts(Arrays.asList(
                recognitionShortcut,
                settingShortcut
        ));
    }
}
