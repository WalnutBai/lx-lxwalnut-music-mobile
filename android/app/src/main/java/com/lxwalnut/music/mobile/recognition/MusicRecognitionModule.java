package com.lxwalnut.music.mobile.recognition;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.PixelFormat;
import android.graphics.Outline;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.content.ContextCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.PermissionAwareActivity;
import com.facebook.react.bridge.BaseActivityEventListener;

import com.facebook.react.modules.core.PermissionListener;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.io.ByteArrayOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

public class MusicRecognitionModule extends ReactContextBaseJavaModule implements PermissionListener {
    private static final String TAG = "MusicRecognition";
    private static final int PERMISSION_REQUEST_CODE = 1001;
    private static final int MEDIA_PROJECTION_REQUEST_CODE = 1002;

    private static final int SAMPLE_RATE = 8000;
    private static final int CHANNEL_CONFIG = AudioFormat.CHANNEL_IN_MONO;
    private static final int AUDIO_FORMAT = AudioFormat.ENCODING_PCM_16BIT;
    private static final int RECORD_DURATION_SECONDS = 10;
    private static final int NETEASE_THEME_COLOR = 0xFFE8434A;
    private static final int KUGOU_THEME_COLOR = 0xFF7EB6FF;

    private final ReactApplicationContext reactContext;
    private final Handler mainHandler;
    private AudioRecord audioRecord;
    private volatile boolean isRecording = false;
    private WindowManager windowManager;
    private View floatingContainer;
    private LinearLayout expandedPanel;
    private TextView statusTextView;
    private TextView wySourceView;
    private TextView kgSourceView;
    private TextView microphoneInputView;
    private TextView systemInputView;

    private ImageView startButtonIconView;
    private LinearLayout resultsContainer;
    private View logoButtonView;
    private boolean isExpanded = false;
    private String audioInputSource = "microphone";
    private boolean logoHidden = false;
    private Runnable autoHideRunnable = null;
    private static final int AUTO_HIDE_DELAY_MS = 10000;
    private static final int WIDGET_WIDTH = 120;
    private static final int PANEL_WIDTH = 760;
    private int snappedEdge = 0;           // 0=none, 1=LEFT, 2=RIGHT
    private static final int LEFT_EDGE = 1;
    private static final int RIGHT_EDGE = 2;
    private boolean logoWasHiddenAtTouchDown = false;
    private final SharedPreferences preferences;
    private String recognitionSource = "wy";
    private WebView fingerprintWebView;
    private boolean fingerprintPageReady = false;
    private String pendingPcmBase64;
    private final BaseActivityEventListener activityEventListener = new BaseActivityEventListener() {
        @Override
        public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {
            if (requestCode != MEDIA_PROJECTION_REQUEST_CODE) return;
            if (resultCode != Activity.RESULT_OK || data == null) {
                isRecording = false;
                setStatus("未授权系统内声音捕获");
                updateStartBtn("开始识别", false);
                return;
            }
            startSystemRecording(resultCode, data);
        }
    };

    public MusicRecognitionModule(ReactApplicationContext reactContext) {
        super(reactContext);
        this.reactContext = reactContext;
        this.mainHandler = new Handler(Looper.getMainLooper());
        this.preferences = reactContext.getSharedPreferences("music_recognition", Context.MODE_PRIVATE);
        this.recognitionSource = preferences.getString("source", "wy");
        if (!"kg".equals(this.recognitionSource)) this.recognitionSource = "wy";
        this.audioInputSource = preferences.getString("audio_input", "microphone");
        if (!"system".equals(this.audioInputSource)) this.audioInputSource = "microphone";
        reactContext.addActivityEventListener(activityEventListener);
        deleteLegacyRecordingFiles();
    }
    @Override
    public void invalidate() {
        isRecording = false;
        reactContext.removeActivityEventListener(activityEventListener);
        MusicRecognitionCaptureService.stopCapture(reactContext);
        releaseMicrophoneRecorder(audioRecord);
        super.invalidate();
    }

    @ReactMethod
    public void getRecognitionSource(Promise promise) {
        promise.resolve(recognitionSource);
    }

    @ReactMethod
    public void setRecognitionSource(String source, Promise promise) {
        recognitionSource = "kg".equals(source) ? "kg" : "wy";
        preferences.edit().putString("source", recognitionSource).apply();
        mainHandler.post(this::updateRecognitionSourceOptions);
        promise.resolve(null);
    }

    private int getScreenWidth() {
        return reactContext.getResources().getDisplayMetrics().widthPixels;
    }

    private void resetAutoHideTimer() {
        if (autoHideRunnable != null) {
            mainHandler.removeCallbacks(autoHideRunnable);
            logToJS("自动隐藏计时器已重置");
        }
        if (!isExpanded && !isRecording) {
            autoHideRunnable = () -> hideLogoButton();
            mainHandler.postDelayed(autoHideRunnable, AUTO_HIDE_DELAY_MS);
            logToJS("自动隐藏计时器已启动，" + (AUTO_HIDE_DELAY_MS / 1000) + "秒后执行");
        } else {
            logToJS("跳过自动隐藏计时（isExpanded=" + isExpanded + ", isRecording=" + isRecording + "）");
        }
    }

    /**
     * 10-second auto-hide: snap half the widget off the nearest screen edge.
     * Uses params.x (real window position) — NOT translationX.
     * Requires FLAG_LAYOUT_NO_LIMITS for off-screen rendering.
     */
    private void hideLogoButton() {
        if (logoButtonView == null || windowManager == null || floatingContainer == null || logoHidden) return;
        logoHidden = true;
        logToJS("悬浮按钮自动隐藏：滑出一半 + 半透明");

        logoButtonView.post(() -> {
            if (!logoHidden || logoButtonView.getWidth() == 0) return;

            WindowManager.LayoutParams params = (WindowManager.LayoutParams) floatingContainer.getLayoutParams();
            int widgetWidth = logoButtonView.getWidth();
            int halfWidget = widgetWidth / 2;
            int screenWidth = getScreenWidth();
            int currentX = params.x;

            // Decide which edge is closer
            int leftEdgeTarget = -halfWidget;
            int rightEdgeTarget = screenWidth - halfWidget;
            int distToLeft = Math.abs(currentX - leftEdgeTarget);
            int distToRight = Math.abs(currentX - rightEdgeTarget);
            int targetX = (distToLeft <= distToRight) ? leftEdgeTarget : rightEdgeTarget;
            snappedEdge = (distToRight <= distToLeft) ? RIGHT_EDGE : LEFT_EDGE;

            final int startX = currentX;
            final int delta = targetX - startX;

            android.animation.ValueAnimator animator = android.animation.ValueAnimator.ofInt(0, 1000);
            animator.setDuration(300);
            animator.setInterpolator(new android.view.animation.DecelerateInterpolator());
            animator.addUpdateListener(animation -> {
                float fraction = animation.getAnimatedFraction();
                params.x = startX + (int) (delta * fraction);
                try {
                    windowManager.updateViewLayout(floatingContainer, params);
                } catch (Exception e) {
                    Log.e(TAG, "Hide animation failed", e);
                }
            });
            animator.start();

            logoButtonView.animate()
                .alpha(0.5f)
                .setDuration(300)
                .start();
        });
    }

    /**
     * Restore the widget to fully visible position at the snapped edge.
     * Left:  params.x = 0
     * Right: params.x = screenWidth - widgetWidth
     * Optionally runs onComplete after animation finishes (for click-to-expand).
     */
    private void showLogoButton() {
        showLogoButton(null);
    }

    private void showLogoButton(Runnable onComplete) {
        if (logoButtonView == null || windowManager == null || floatingContainer == null) return;
        logoHidden = false;
        logToJS("悬浮按钮恢复显示：滑回安全边缘 + 全透明");

        WindowManager.LayoutParams params = (WindowManager.LayoutParams) floatingContainer.getLayoutParams();
        int screenWidth = getScreenWidth();
        int widgetWidth = logoButtonView.getWidth();

        // Target: fully visible edge (NOT half-off)
        int targetX = (snappedEdge == RIGHT_EDGE)
            ? (screenWidth - widgetWidth)
            : 0;

        final int startX = params.x;
        final int delta = targetX - startX;

        if (delta == 0) {
            logoButtonView.setAlpha(1.0f);
            if (onComplete != null) onComplete.run();
            return;
        }

        android.animation.ValueAnimator animator = android.animation.ValueAnimator.ofInt(0, 1000);
        animator.setDuration(300);
        animator.setInterpolator(new android.view.animation.DecelerateInterpolator());
        animator.addUpdateListener(animation -> {
            float fraction = animation.getAnimatedFraction();
            params.x = startX + (int) (delta * fraction);
            try {
                windowManager.updateViewLayout(floatingContainer, params);
            } catch (Exception e) {
                Log.e(TAG, "Restore animation failed", e);
            }
        });

        if (onComplete != null) {
            animator.addListener(new android.animation.AnimatorListenerAdapter() {
                @Override
                public void onAnimationEnd(android.animation.Animator animation) {
                    onComplete.run();
                }
            });
        }

        animator.start();

        logoButtonView.animate()
            .alpha(1.0f)
            .setDuration(300)
            .start();
    }

    @Override
    public String getName() {
        return "MusicRecognitionModule";
    }

    private void log(String msg) {
        Log.i(TAG, msg);
    }

    private void logToJS(String msg) {
        Log.i(TAG, msg);
        mainHandler.post(() -> {
            try {
                WritableMap params = Arguments.createMap();
                params.putString("type", "log");
                params.putString("message", msg);
                reactContext
                        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                        .emit("MusicRecognitionEvent", params);
            } catch (Exception e) {
                Log.e(TAG, "sendEvent failed", e);
            }
        });
    }

    @ReactMethod
    public void checkOverlayPermission(Promise promise) {
        log("检查悬浮窗权限...");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(reactContext)) {
            log("悬浮窗权限未授予");
            promise.reject("PERMISSION_DENIED", "Overlay permission not granted");
        } else {
            log("悬浮窗权限已授予");
            promise.resolve(true);
        }
    }

    @ReactMethod
    public void openOverlayPermissionActivity(Promise promise) {
        log("打开悬浮窗权限设置...");
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(reactContext)) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + reactContext.getApplicationContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                reactContext.startActivity(intent);
            }
            promise.resolve(true);
        } catch (Exception e) {
            promise.reject("ERROR", e.getMessage());
        }
    }

    @ReactMethod
    public void checkMicrophonePermission(Promise promise) {
        log("检查麦克风权限...");
        if (ContextCompat.checkSelfPermission(reactContext, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            log("麦克风权限未授予，请求中...");
            Activity activity = getCurrentActivity();
            if (activity instanceof PermissionAwareActivity) {
                ((PermissionAwareActivity) activity).requestPermissions(
                        new String[]{Manifest.permission.RECORD_AUDIO},
                        PERMISSION_REQUEST_CODE,
                        (requestCode, permissions, grantResults) -> {
                            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                                log("麦克风权限已授予");
                                promise.resolve(true);
                            } else {
                                log("麦克风权限被拒绝");
                                promise.reject("PERMISSION_DENIED", "Microphone permission denied");
                            }
                            return true;
                        }
                );
            } else {
                promise.reject("NO_ACTIVITY", "No current activity");
            }
        } else {
            log("麦克风权限已授予");
            promise.resolve(true);
        }
    }

    @Override
    public boolean onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        return false;
    }

    @ReactMethod
    public void showFloatingButton() {
        log("显示悬浮按钮...");
        mainHandler.post(() -> {
            try {
                // 如果悬浮窗已存在，则关闭它（切换行为）
                if (floatingContainer != null) {
                    log("悬浮按钮已存在，关闭它");
                    hideFloatingButtonInternal();
                    return;
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(reactContext)) {
                    log("无悬浮窗权限，无法显示");
                    return;
                }

                windowManager = (WindowManager) reactContext.getSystemService(Context.WINDOW_SERVICE);

                int layoutFlag;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    layoutFlag = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
                } else {
                    layoutFlag = WindowManager.LayoutParams.TYPE_PHONE;
                }

                floatingContainer = createFloatingView();

                WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                        WindowManager.LayoutParams.WRAP_CONTENT,
                        WindowManager.LayoutParams.WRAP_CONTENT,
                        layoutFlag,
                        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                            | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                        PixelFormat.TRANSLUCENT
                );
                params.gravity = Gravity.LEFT | Gravity.CENTER_VERTICAL;
                params.x = 0; // 按钮紧贴屏幕边缘
                params.y = 0;

                windowManager.addView(floatingContainer, params);
                log("悬浮按钮显示成功");
            } catch (Exception e) {
                Log.e(TAG, "Failed to show floating button", e);
                log("显示悬浮按钮失败: " + e.getMessage());
            }
        });
    }
    private void initFingerprintWebView() {
        if (fingerprintWebView != null) return;
        fingerprintWebView = new WebView(reactContext);
        WebSettings settings = fingerprintWebView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(true);
        fingerprintWebView.addJavascriptInterface(new FingerprintBridge(), "AndroidRecognition");
        fingerprintWebView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                fingerprintPageReady = true;
                if (pendingPcmBase64 != null) generateNeteaseFingerprint(pendingPcmBase64);
            }
        });
        if (floatingContainer instanceof FrameLayout) {
            ((FrameLayout) floatingContainer).addView(
                    fingerprintWebView,
                    new FrameLayout.LayoutParams(1, 1)
            );
        }
        fingerprintWebView.loadUrl("file:///android_asset/music-recognition/index.html");
    }

    private void generateNeteaseFingerprint(String pcmBase64) {
        pendingPcmBase64 = pcmBase64;
        mainHandler.post(() -> {
            initFingerprintWebView();
            if (!fingerprintPageReady || fingerprintWebView == null) return;
            String encoded = JSONObject.quote(pendingPcmBase64);
            pendingPcmBase64 = null;
            fingerprintWebView.evaluateJavascript("generateFingerprint(" + encoded + ")", null);
        });
    }

    private final class FingerprintBridge {
        @JavascriptInterface
        public void onFingerprint(String fingerprint) {
            sendNeteaseFingerprintToApi(fingerprint);
        }

        @JavascriptInterface
        public void onFingerprintError(String message) {
            setStatus("网易云指纹生成失败: " + message);
            updateStartBtn("重新识别", false);
        }
    }

    private void hideFloatingButtonInternal() {
        try {
            if (autoHideRunnable != null) {
                mainHandler.removeCallbacks(autoHideRunnable);
                autoHideRunnable = null;
            }
            logoHidden = false;
            snappedEdge = 0;
            logoWasHiddenAtTouchDown = false;
            isRecording = false;
            MusicRecognitionCaptureService.stopCapture(reactContext);
            releaseMicrophoneRecorder(audioRecord);
            if (fingerprintWebView != null) {
                fingerprintWebView.destroy();
                fingerprintWebView = null;
                fingerprintPageReady = false;
                pendingPcmBase64 = null;
            }
            if (floatingContainer != null && windowManager != null) {
                windowManager.removeView(floatingContainer);
                floatingContainer = null;
                expandedPanel = null;
                statusTextView = null;
                resultsContainer = null;
                logoButtonView = null;
                wySourceView = null;
                kgSourceView = null;
                microphoneInputView = null;
                systemInputView = null;
                isExpanded = false;
                isRecording = false;
                log("悬浮按钮已隐藏");
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to hide floating button", e);
        }
    }

    @ReactMethod
    public void hideFloatingButton() {
        log("隐藏悬浮按钮...");
        mainHandler.post(this::hideFloatingButtonInternal);
    }

    private void deleteLegacyRecordingFiles() {
        deleteRecordingFilesIn(reactContext.getExternalFilesDir(null));
        deleteRecordingFilesIn(reactContext.getFilesDir());
    }

    private void deleteRecordingFilesIn(java.io.File directory) {
        if (directory == null) return;
        java.io.File[] files = directory.listFiles((dir, name) ->
                name.startsWith("recording_") && name.endsWith(".wav"));
        if (files == null) return;
        for (java.io.File file : files) {
            if (!file.delete()) Log.w(TAG, "无法删除旧录音文件: " + file.getAbsolutePath());
        }
    }



    private FrameLayout createFloatingView() {
        FrameLayout container = new FrameLayout(reactContext);

        ImageView logoButton = new ImageView(reactContext);
        try {
            int resId = reactContext.getResources().getIdentifier("ic_launcher", "mipmap", reactContext.getPackageName());
            if (resId != 0) {
                logoButton.setImageResource(resId);
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not load launcher icon", e);
        }

        // 整体放大：小巧圆形 logo
        FrameLayout.LayoutParams logoParams = new FrameLayout.LayoutParams(120, 120);
        logoButton.setLayoutParams(logoParams);
        logoButton.setScaleType(ImageView.ScaleType.CENTER_CROP);
        logoButton.setBackgroundColor(0xFF7EB6FF);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            logoButton.setClipToOutline(true);
            logoButton.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    outline.setOval(0, 0, view.getWidth(), view.getHeight());
                }
            });
        }

        // logo 按钮触摸处理：拖拽移动 + 长按3秒关闭 + 短按切换面板
        logoButton.setOnTouchListener(new View.OnTouchListener() {
            private float downX, downY, lastX, lastY;
            private boolean isDragging = false;
            private boolean longPressTriggered = false;
            private Runnable longPressRunnable = null;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        // Record hidden state before any restore
                        logoWasHiddenAtTouchDown = logoHidden;
                        resetAutoHideTimer();
                        downX = event.getRawX();
                        downY = event.getRawY();
                        lastX = event.getRawX();
                        lastY = event.getRawY();
                        isDragging = false;
                        longPressTriggered = false;
                        longPressRunnable = () -> {
                            longPressTriggered = true;
                            logToJS("长按3秒，关闭悬浮窗");
                            hideFloatingButtonInternal();
                        };
                        mainHandler.postDelayed(longPressRunnable, 3000);
                        return true;

                    case MotionEvent.ACTION_MOVE:
                        resetAutoHideTimer();
                        if (!isDragging && (Math.abs(event.getRawX() - downX) > 10 || Math.abs(event.getRawY() - downY) > 10)) {
                            isDragging = true;
                            if (longPressRunnable != null) {
                                mainHandler.removeCallbacks(longPressRunnable);
                                longPressRunnable = null;
                            }
                        }
                        if (isDragging && windowManager != null && floatingContainer != null && logoButtonView != null) {
                            float dx = event.getRawX() - lastX;
                            float dy = event.getRawY() - lastY;
                            WindowManager.LayoutParams params = (WindowManager.LayoutParams) floatingContainer.getLayoutParams();
                            params.x += (int) dx;
                            params.y += (int) dy;

                            // Boundary clamp: never allow off-screen during drag
                            int screenWidth = getScreenWidth();
                            int widgetWidth = logoButtonView.getWidth();
                            params.x = Math.max(0, Math.min(params.x, screenWidth - widgetWidth));

                            try {
                                windowManager.updateViewLayout(floatingContainer, params);
                            } catch (Exception e) {
                                Log.e(TAG, "Update layout failed", e);
                            }
                            lastX = event.getRawX();
                            lastY = event.getRawY();
                        }
                        return true;

                    case MotionEvent.ACTION_UP:
                        if (longPressRunnable != null) {
                            mainHandler.removeCallbacks(longPressRunnable);
                            longPressRunnable = null;
                        }

                        if (!longPressTriggered && isDragging) {
                            // 拖拽松手：按钮停在用户扔到的绝对位置，不做任何吸附
                            // 只重置 10 秒自动隐藏计时
                            resetAutoHideTimer();
                        } else if (!longPressTriggered && !isDragging) {
                            // 点击：如果之前是隐藏状态，先恢复再展开；否则直接切换
                            if (logoWasHiddenAtTouchDown) {
                                showLogoButton(() -> togglePanel());
                            } else {
                                togglePanel();
                            }
                        }

                        isDragging = false;
                        return true;

                    case MotionEvent.ACTION_CANCEL:
                        resetAutoHideTimer();
                        if (longPressRunnable != null) {
                            mainHandler.removeCallbacks(longPressRunnable);
                            longPressRunnable = null;
                        }
                        isDragging = false;
                        return true;
                }
                return false;
            }
        });

        container.addView(logoButton);
        logoButtonView = logoButton;
        // 首次显示时启动自动隐藏计时器
        resetAutoHideTimer();

        expandedPanel = createExpandedPanel();
        expandedPanel.setVisibility(View.GONE);
        // 35度相对斜角布局：让 logo 按钮明显错开，避免与面板重叠
        // 水平偏移远大于垂直偏移 (向右偏移 120，向下偏移 80)
        FrameLayout.LayoutParams panelLayoutParams = new FrameLayout.LayoutParams(
                760, FrameLayout.LayoutParams.WRAP_CONTENT
        );
        panelLayoutParams.leftMargin = 120;  // 水平向右大幅偏移，让 logo 在面板左外侧
        panelLayoutParams.topMargin = 80;    // 垂直向下偏移 (与水平偏移形成 35度斜角)
        expandedPanel.setLayoutParams(panelLayoutParams);
        container.addView(expandedPanel);

        return container;
    }

    private LinearLayout createExpandedPanel() {
        LinearLayout panel = new LinearLayout(reactContext);
        panel.setOrientation(LinearLayout.VERTICAL);
        // 单层干净的白色背景 + 柔和圆角，避免多层 background 叠加产生黑色阴影
        android.graphics.drawable.GradientDrawable panelBg = new android.graphics.drawable.GradientDrawable();
        panelBg.setCornerRadius(24);
        panelBg.setColor(0xE6FFFFFF); // 90%不透明白色
        panel.setBackground(panelBg);
        panel.setPadding(28, 22, 28, 22);
        // 不设置 elevation，避免 WindowManager 悬浮窗渲染异常产生黑色阴影

        // 顶部栏：标题 + 关闭按钮
        LinearLayout topBar = new LinearLayout(reactContext);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        ));
        // 顶部栏支持拖动悬浮窗
        topBar.setOnTouchListener(new View.OnTouchListener() {
            private float downX, downY, lastX, lastY;
            private boolean isDragging = false;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = event.getRawX();
                        downY = event.getRawY();
                        lastX = event.getRawX();
                        lastY = event.getRawY();
                        isDragging = false;
                        return true;

                    case MotionEvent.ACTION_MOVE:
                        if (!isDragging && (Math.abs(event.getRawX() - downX) > 10 || Math.abs(event.getRawY() - downY) > 10)) {
                            isDragging = true;
                        }
                        if (isDragging && windowManager != null && floatingContainer != null) {
                            float dx = event.getRawX() - lastX;
                            float dy = event.getRawY() - lastY;
                            WindowManager.LayoutParams params = (WindowManager.LayoutParams) floatingContainer.getLayoutParams();
                            params.x += (int) dx;
                            params.y += (int) dy;
                            try {
                                windowManager.updateViewLayout(floatingContainer, params);
                            } catch (Exception e) {
                                Log.e(TAG, "Update layout failed", e);
                            }
                            lastX = event.getRawX();
                            lastY = event.getRawY();
                        }
                        return isDragging;

                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        isDragging = false;
                        return true;
                }
                return false;
            }
        });

        TextView title = new TextView(reactContext);
        title.setText("听歌识曲");
        title.setTextSize(17);
        title.setTextColor(0xFF444444);
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        title.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        topBar.addView(title);

        // 关闭按钮 - 小清新
        TextView closeBtn = new TextView(reactContext);
        closeBtn.setText("✕");
        closeBtn.setTextSize(14);
        closeBtn.setTextColor(0xFFBBBBBB);
        closeBtn.setPadding(12, 4, 0, 4);
        closeBtn.setOnClickListener(v -> {
            logToJS("点击关闭按钮，关闭悬浮窗");
            hideFloatingButtonInternal();
        });
        topBar.addView(closeBtn);

        panel.addView(topBar);
        LinearLayout sourceRow = new LinearLayout(reactContext);
        sourceRow.setOrientation(LinearLayout.HORIZONTAL);
        sourceRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams sourceRowParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        sourceRowParams.topMargin = 12;
        sourceRow.setLayoutParams(sourceRowParams);

        TextView sourceLabel = new TextView(reactContext);
        sourceLabel.setText("识曲来源");
        sourceLabel.setTextSize(14);
        sourceLabel.setTextColor(0xFF666666);
        sourceRow.addView(sourceLabel, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        wySourceView = createSourceOption("网易", "wy");
        kgSourceView = createSourceOption("酷狗", "kg");
        sourceRow.addView(wySourceView);
        sourceRow.addView(kgSourceView);
        updateRecognitionSourceOptions();
        panel.addView(sourceRow);
        LinearLayout inputRow = new LinearLayout(reactContext);
        inputRow.setOrientation(LinearLayout.HORIZONTAL);
        inputRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams inputRowParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        inputRowParams.topMargin = 8;
        inputRow.setLayoutParams(inputRowParams);

        TextView inputLabel = new TextView(reactContext);
        inputLabel.setText("声音来源");
        inputLabel.setTextSize(14);
        inputLabel.setTextColor(0xFF666666);
        inputRow.addView(inputLabel, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        microphoneInputView = createAudioInputOption("麦克风", "microphone");
        systemInputView = createAudioInputOption("系统内", "system");
        inputRow.addView(microphoneInputView);
        inputRow.addView(systemInputView);
        updateAudioInputOptions();
        panel.addView(inputRow);

        // 开始识别按钮 - 小清新
        FrameLayout startBtnWrapper = new FrameLayout(reactContext);
        LinearLayout.LayoutParams btnWrapperParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        btnWrapperParams.topMargin = 12;
        startBtnWrapper.setLayoutParams(btnWrapperParams);

        FrameLayout startBtn = new FrameLayout(reactContext);
        startBtn.setId(android.R.id.button1);
        android.graphics.drawable.GradientDrawable btnBg = new android.graphics.drawable.GradientDrawable();
        btnBg.setCornerRadius(12);
        btnBg.setColor(getRecognitionThemeColor());
        startBtn.setBackground(btnBg);

        LinearLayout btnContent = new LinearLayout(reactContext);
        btnContent.setOrientation(LinearLayout.HORIZONTAL);
        btnContent.setGravity(Gravity.CENTER);
        btnContent.setPadding(28, 14, 28, 14);

        startButtonIconView = new ImageView(reactContext);
        updateStartButtonIcon();
        LinearLayout.LayoutParams iconParams = new LinearLayout.LayoutParams(36, 36);
        iconParams.setMargins(0, 0, 10, 0);
        startButtonIconView.setLayoutParams(iconParams);
        startButtonIconView.setScaleType(ImageView.ScaleType.CENTER_INSIDE);

        TextView btnText = new TextView(reactContext);
        btnText.setId(android.R.id.text1);
        btnText.setText("开始识别");
        btnText.setTextSize(15);
        btnText.setTextColor(0xFFFFFFFF);
        btnText.setGravity(Gravity.CENTER);

        btnContent.addView(startButtonIconView);
        btnContent.addView(btnText);
        startBtn.addView(btnContent);

        startBtn.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
        ));
        startBtn.setOnClickListener(v -> onStartRecognizeClick());
        startBtnWrapper.addView(startBtn);

        panel.addView(startBtnWrapper);

        // 状态文字
        statusTextView = new TextView(reactContext);
        statusTextView.setText("结果:点击跳转，长按复制");
        statusTextView.setTextSize(12);
        statusTextView.setTextColor(0xFFAAAAAA);
        statusTextView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        statusParams.topMargin = 8;
        statusTextView.setLayoutParams(statusParams);
        panel.addView(statusTextView);

        // 识别结果
        resultsContainer = new LinearLayout(reactContext);
        resultsContainer.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams resultsParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        resultsParams.topMargin = 8;
        resultsContainer.setLayoutParams(resultsParams);
        panel.addView(resultsContainer);

        LinearLayout.LayoutParams panelParams = new LinearLayout.LayoutParams(760, LinearLayout.LayoutParams.WRAP_CONTENT);
        panel.setLayoutParams(panelParams);

        return panel;
    }

    /**
     * 判断触摸点是否在 logo 按钮区域内
     */
    private boolean isTouchOnLogo(float rawX, float rawY) {
        if (logoButtonView == null) return false;
        int[] loc = new int[2];
        logoButtonView.getLocationOnScreen(loc);
        return rawX >= loc[0] && rawX <= loc[0] + logoButtonView.getWidth()
                && rawY >= loc[1] && rawY <= loc[1] + logoButtonView.getHeight();
    }

    /**
     * Toggle the expanded panel.
     * Rule: Always 45° bottom-right offset (leftMargin=120, topMargin=80).
     * If widget is on the right side of screen, shift the entire container
     * leftward by PANEL_WIDTH so the panel doesn't overflow the viewport.
     */
    /**
     * 切换展开面板。
     * 原子级渲染法则：先计算最终坐标 → 同步 commit 容器位置 → 再淡入面板。
     * 绝不让面板在坐标未就绪时暴露给用户。
     */
    private void togglePanel() {
        if (expandedPanel == null) return;
        isExpanded = !isExpanded;

        if (isExpanded && floatingContainer != null && logoButtonView != null) {
            WindowManager.LayoutParams params = (WindowManager.LayoutParams) floatingContainer.getLayoutParams();
            int screenWidth = getScreenWidth();
            int widgetWidth = logoButtonView.getWidth();

            // 固定 45° 偏移：按钮左上角，面板斜右下角
            FrameLayout.LayoutParams panelLayoutParams = (FrameLayout.LayoutParams) expandedPanel.getLayoutParams();
            panelLayoutParams.leftMargin = 120;
            panelLayoutParams.topMargin = 80;
            expandedPanel.setLayoutParams(panelLayoutParams);

            // 判断按钮在屏幕哪半边
            int widgetRight = params.x + widgetWidth;
            boolean isOnRightSide = (widgetRight > screenWidth / 2);

            // 第一步：直接计算最终安全坐标（不做动画，一步到位）
            int targetX;
            if (isOnRightSide) {
                // 右侧：容器左移，确保面板不飞出屏幕
                // 面板右边界 = container_x + 120 + 760 = container_x + 880
                // 要求 container_x + 880 <= screenWidth → container_x <= screenWidth - 880
                targetX = Math.max(0, screenWidth - 880);
            } else {
                // 左侧：容器归零
                targetX = 0;
            }

            // 第二步：原子级同步——先 commit 坐标，面板此时还是 GONE
            params.x = targetX;
            windowManager.updateViewLayout(floatingContainer, params);

            // 第三步：面板先设为 VISIBLE 但 alpha=0，然后淡入
            expandedPanel.setAlpha(0.0f);
            expandedPanel.setVisibility(View.VISIBLE);
            expandedPanel.animate()
                .alpha(1.0f)
                .setDuration(150)
                .start();

            log("面板已展开，容器原子级定位完成");
        } else if (!isExpanded) {
            expandedPanel.setVisibility(View.GONE);
        }

        resetAutoHideTimer();
    }

    private void setStatus(String text) {
        mainHandler.post(() -> {
            if (statusTextView != null) {
                statusTextView.setText(text);
            }
        });
        Log.i(TAG, "状态: " + text);
    }

    private void updateStartBtn(String text, boolean isRecording) {
        mainHandler.post(() -> {
            if (expandedPanel != null) {
                View btnFrame = expandedPanel.findViewById(android.R.id.button1);
                TextView btnText = expandedPanel.findViewById(android.R.id.text1);
                if (btnFrame != null && btnText != null) {
                    btnText.setText(text);
                    android.graphics.drawable.GradientDrawable btnBg = new android.graphics.drawable.GradientDrawable();
                    btnBg.setCornerRadius(12);
                    if (isRecording) {
                        btnBg.setColor(0xFFD0D0D0);
                        btnText.setTextColor(0xFF888888);
                    } else {
                        btnBg.setColor(getRecognitionThemeColor());
                        btnText.setTextColor(0xFFFFFFFF);
                    }
                    btnFrame.setBackground(btnBg);
                }
            }
        });
    }

    private void onStartRecognizeClick() {
        if (isRecording) {
            isRecording = false;
            if ("system".equals(audioInputSource)) {
                MusicRecognitionCaptureService.stopCapture(reactContext);
            } else {
                releaseMicrophoneRecorder(audioRecord);
            }
            setStatus("已停止识别");
            updateStartBtn("开始识别", false);
            return;
        }

        if (ContextCompat.checkSelfPermission(reactContext, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            Activity activity = getCurrentActivity();
            if (activity instanceof PermissionAwareActivity) {
                ((PermissionAwareActivity) activity).requestPermissions(
                        new String[]{Manifest.permission.RECORD_AUDIO},
                        PERMISSION_REQUEST_CODE,
                        (requestCode, permissions, grantResults) -> {
                            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                                mainHandler.post(this::startSelectedRecording);
                            } else {
                                mainHandler.post(() -> setStatus("需要录音权限"));
                            }
                            return true;
                        }
                );
            } else {
                setStatus("需要录音权限");
            }
            return;
        }
        startSelectedRecording();
    }

    private void startSelectedRecording() {
        if ("system".equals(audioInputSource)) requestSystemAudioCapture();
        else startRecording();
    }

    private void requestSystemAudioCapture() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            setStatus("系统内识别需要 Android 10 或更高版本");
            return;
        }
        Activity activity = getCurrentActivity();
        if (activity == null) {
            setStatus("无法打开系统音频授权");
            return;
        }
        android.media.projection.MediaProjectionManager manager =
                (android.media.projection.MediaProjectionManager)
                        reactContext.getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            setStatus("设备不支持系统音频捕获");
            return;
        }
        isRecording = true;
        setStatus("请授权捕获系统内声音");
        updateStartBtn("等待系统授权...", true);
        // Android 14+ 必须显式指定 MediaProjectionConfig.createConfigForDefaultDisplay()：
        // 无参重载会让系统授权对话框出现「共享单个应用」选项，用户选择后系统侧会把目标
        // 应用的已存在实例重新 start，singleTask 处于非 stopped 状态时 ActivityThread
        // 直接抛 IllegalStateException: Can't start activity that is not stopped（闪退，
        // 异常在系统回发事务中抛出，应用无法捕获）。限制为整屏共享即可满足识曲所需的
        // 系统音频捕获（AudioPlaybackCapture），单应用共享对本功能无任何收益。
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            activity.startActivityForResult(
                    manager.createScreenCaptureIntent(
                            android.media.projection.MediaProjectionConfig.createConfigForDefaultDisplay()),
                    MEDIA_PROJECTION_REQUEST_CODE);
        } else {
            activity.startActivityForResult(manager.createScreenCaptureIntent(), MEDIA_PROJECTION_REQUEST_CODE);
        }
    }

    private void startSystemRecording(int resultCode, Intent resultData) {
        MusicRecognitionCaptureService.startCapture(
                reactContext,
                resultCode,
                resultData,
                new MusicRecognitionCaptureService.Listener() {
                    @Override
                    public void onCaptureStarted() {
                        isRecording = true;
                        setStatus("正在录制系统内声音...");
                        updateStartBtn("识别中... " + RECORD_DURATION_SECONDS + "秒", true);
                    }

                    @Override
                    public void onCaptureProgress(int remainingSeconds) {
                        updateStartBtn("识别中... " + remainingSeconds + "秒", true);
                    }

                    @Override
                    public void onCaptureComplete(byte[] pcmData) {
                        isRecording = false;
                        processCapturedAudio(pcmData);
                    }

                    @Override
                    public void onCaptureError(String message) {
                        isRecording = false;
                        setStatus(message);
                        updateStartBtn("重新识别", false);
                    }
                }
        );
    }

    private void startRecording() {
        int bufferSize = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT);
        if (bufferSize == AudioRecord.ERROR || bufferSize == AudioRecord.ERROR_BAD_VALUE) {
            setStatus("录音初始化失败");
            updateStartBtn("重新识别", false);
            return;
        }

        try {
            AudioRecord recorder = new AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    SAMPLE_RATE,
                    CHANNEL_CONFIG,
                    AUDIO_FORMAT,
                    bufferSize * 2
            );
            if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                recorder.release();
                setStatus("录音设备初始化失败");
                updateStartBtn("重新识别", false);
                return;
            }

            audioRecord = recorder;
            isRecording = true;
            recorder.startRecording();
            setStatus("正在录制麦克风...");
            updateStartBtn("识别中... " + RECORD_DURATION_SECONDS + "秒", true);
            new Thread(() -> recordMicrophone(recorder, bufferSize), "RecognitionMicrophone").start();
        } catch (SecurityException e) {
            isRecording = false;
            setStatus("录音权限被拒绝");
            updateStartBtn("开始识别", false);
        } catch (Exception e) {
            isRecording = false;
            setStatus("录音失败: " + e.getMessage());
            updateStartBtn("重新识别", false);
        }
    }

    private void recordMicrophone(AudioRecord recorder, int bufferSize) {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[bufferSize];
        int totalBytes = SAMPLE_RATE * RECORD_DURATION_SECONDS * 2;
        int bytesRead = 0;
        try {
            while (isRecording && bytesRead < totalBytes) {
                int read = recorder.read(buffer, 0, Math.min(buffer.length, totalBytes - bytesRead));
                if (read > 0) {
                    output.write(buffer, 0, read);
                    bytesRead += read;
                    int remaining = Math.max(0, (totalBytes - bytesRead) / (SAMPLE_RATE * 2));
                    updateStartBtn("识别中... " + remaining + "秒", true);
                } else if (read < 0) {
                    throw new IllegalStateException("读取麦克风失败: " + read);
                }
            }
            boolean completed = isRecording && bytesRead >= totalBytes;
            isRecording = false;
            releaseMicrophoneRecorder(recorder);
            if (completed) processCapturedAudio(output.toByteArray());
        } catch (Exception e) {
            boolean stoppedByUser = !isRecording;
            isRecording = false;
            releaseMicrophoneRecorder(recorder);
            if (!stoppedByUser) {
                setStatus("录音失败: " + e.getMessage());
                updateStartBtn("重新识别", false);
            }
        }
    }

    private synchronized void releaseMicrophoneRecorder(AudioRecord recorder) {
        if (recorder == null || audioRecord != recorder) return;
        audioRecord = null;
        try {
            recorder.stop();
        } catch (Exception ignored) {
        }
        recorder.release();
    }

    private void processCapturedAudio(byte[] pcmData) {
        if (pcmData.length == 0) {
            setStatus("没有捕获到音频");
            updateStartBtn("重新识别", false);
            return;
        }
        setStatus("识别中...");
        updateStartBtn("等待中...", true);
        if ("wy".equals(recognitionSource)) sendToNeteaseApi(pcmData);
        else sendToApi(pcmData);
    }

    private void sendToApi(byte[] pcmData) {
        new Thread(() -> {
            try {
                String fpid = String.valueOf(System.currentTimeMillis());
                String dfid = "8N56O9BOG0BLY16UGKZ4KK2M";
                String mid = "5f5ff6b534ce4f1702c642b779648ed3";
                String appid = "1005";
                String clientver = "20489";
                String clienttime = String.valueOf(System.currentTimeMillis() / 1000);

                // 构建参数（按key排序生成签名）
                java.util.TreeMap<String, String> paramMap = new java.util.TreeMap<>();
                paramMap.put("appid", appid);
                paramMap.put("area_code", "1");
                paramMap.put("clienttime", clienttime);
                paramMap.put("clientver", clientver);
                paramMap.put("dfid", dfid);
                paramMap.put("fpid", fpid);
                paramMap.put("include_unpublish", "1");
                paramMap.put("mid", mid);
                paramMap.put("multi_result", "1");
                paramMap.put("useid", "1898352613");

                // 生成签名：MD5(salt + sorted_params_string + data + salt)
                // 注意：对于二进制数据（PCM），签名需要包含数据本身
                StringBuilder paramsString = new StringBuilder();
                for (java.util.Map.Entry<String, String> entry : paramMap.entrySet()) {
                    paramsString.append(entry.getKey()).append("=").append(entry.getValue());
                }

                String salt = "OIlwieks28dk2k092lksi2UIkp";
                // 用字节数组拼接签名：salt + paramsString + pcmData + salt
                java.security.MessageDigest md = java.security.MessageDigest.getInstance("MD5");
                md.update(salt.getBytes("UTF-8"));
                md.update(paramsString.toString().getBytes("UTF-8"));
                md.update(pcmData);
                md.update(salt.getBytes("UTF-8"));
                byte[] digest = md.digest();
                StringBuilder sigBuilder = new StringBuilder();
                for (byte b : digest) {
                    sigBuilder.append(String.format("%02x", b));
                }
                String signature = sigBuilder.toString();

                // 构建 URL
                StringBuilder urlBuilder = new StringBuilder("https://gateway.kugou.com/fingerprint.service/v1/music_trackid_mulit?");
                for (java.util.Map.Entry<String, String> entry : paramMap.entrySet()) {
                    urlBuilder.append(entry.getKey()).append("=").append(entry.getValue()).append("&");
                }
                urlBuilder.append("signature=").append(signature);

                String apiUrl = urlBuilder.toString();
                logToJS("=== 开始 API 请求 ===");
                logToJS("签名参数: " + paramsString.toString());
                logToJS("签名: " + signature);
                logToJS("URL: " + apiUrl);
                logToJS("PCM: " + pcmData.length + " bytes");

                setStatus("正在请求 API...");

                java.net.URL url = new java.net.URL(apiUrl);
                java.net.HttpURLConnection conn = (java.net.HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/octet-stream");
                conn.setRequestProperty("User-Agent", "KuGou/11490 (Android)");
                conn.setRequestProperty("Cookie", "KugooID=1898352613; userid=1898352613; token=0f09b5ab0836bba4d76f12406401479e4535ae0097491274892a876c4fe1b93a; dfid=8N56O9BOG0BLY16UGKZ4KK2M; mid=5f5ff6b534ce4f1702c642b779648ed3");
                conn.setDoOutput(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(15000);

                setStatus("正在发送音频数据...");
                long startTime = System.currentTimeMillis();
                
                java.io.OutputStream os = conn.getOutputStream();
                os.write(pcmData);
                os.flush();
                os.close();

                setStatus("等待服务器响应...");
                int responseCode = conn.getResponseCode();
                long elapsed = System.currentTimeMillis() - startTime;
                logToJS("响应码: " + responseCode + " | 耗时: " + elapsed + "ms");

                String response = null;
                try {
                    java.io.InputStream is = (responseCode == 200) ? conn.getInputStream() : conn.getErrorStream();
                    if (is != null) {
                        ByteArrayOutputStream responseBaos = new ByteArrayOutputStream();
                        byte[] buf = new byte[4096];
                        int len;
                        while ((len = is.read(buf)) != -1) {
                            responseBaos.write(buf, 0, len);
                        }
                        response = responseBaos.toString("UTF-8");
                        is.close();
                    }
                } catch (Exception e) {
                    logToJS("读取响应失败: " + e.getMessage());
                }

                conn.disconnect();

                if (response != null && response.length() > 0) {
                    logToJS("响应长度: " + response.length() + " bytes");
                    // 打印完整服务器响应包体
                    logToJS("=== 完整服务器响应 ===");
                    // 分段打印，避免单条日志过长
                    int chunkSize = 2000;
                    for (int offset = 0; offset < response.length(); offset += chunkSize) {
                        String chunk = response.substring(offset, Math.min(offset + chunkSize, response.length()));
                        logToJS("[响应 " + offset + "-" + Math.min(offset + chunkSize, response.length()) + "] " + chunk);
                    }
                    logToJS("=== 响应结束 ===");
                    parseResults(response, "kg");
                } else {
                    logToJS("响应为空 | HTTP " + responseCode);
                    setStatus("请求失败: HTTP " + responseCode);
                    updateStartBtn("重新识别", false);
                }
            } catch (Exception e) {
                Log.e(TAG, "API error", e);
                String errorDetail = e.getClass().getSimpleName() + ": " + e.getMessage();
                logToJS("!!! API 错误: " + errorDetail);
                setStatus("网络错误: " + errorDetail);
                updateStartBtn("重新识别", false);
            }
        }).start();
    }

    private TextView createSourceOption(String label, String source) {
        TextView option = new TextView(reactContext);
        option.setText(label);
        option.setTextSize(13);
        option.setGravity(Gravity.CENTER);
        option.setPadding(18, 8, 18, 8);
        option.setOnClickListener(v -> {
            if (isRecording || source.equals(recognitionSource)) return;
            recognitionSource = source;
            preferences.edit().putString("source", recognitionSource).apply();
            updateRecognitionSourceOptions();
            if (resultsContainer != null) resultsContainer.removeAllViews();
            setStatus("已切换识曲来源：" + label);
        });
        return option;
    }
    private TextView createAudioInputOption(String label, String source) {
        TextView option = new TextView(reactContext);
        option.setText(label);
        option.setTextSize(13);
        option.setGravity(Gravity.CENTER);
        option.setPadding(18, 8, 18, 8);
        option.setOnClickListener(v -> {
            if (isRecording || source.equals(audioInputSource)) return;
            audioInputSource = source;
            preferences.edit().putString("audio_input", audioInputSource).apply();
            updateAudioInputOptions();
            if (resultsContainer != null) resultsContainer.removeAllViews();
            setStatus("已切换声音来源：" + label);
        });
        return option;
    }

    private void updateAudioInputOptions() {
        updateRecognitionSourceOption(
                microphoneInputView,
                "microphone".equals(audioInputSource),
                getRecognitionThemeColor()
        );
        updateRecognitionSourceOption(
                systemInputView,
                "system".equals(audioInputSource),
                getRecognitionThemeColor()
        );
    }


    private int getRecognitionThemeColor() {
        return "wy".equals(recognitionSource) ? NETEASE_THEME_COLOR : KUGOU_THEME_COLOR;
    }

    private void updateStartButtonIcon() {
        if (startButtonIconView == null) return;
        int iconResId = reactContext.getResources().getIdentifier(
                "wy".equals(recognitionSource) ? "ic_recognition_netease" : "ic_recognition_kugou",
                "drawable",
                reactContext.getPackageName()
        );
        if (iconResId != 0) startButtonIconView.setImageResource(iconResId);
    }

    private void updateRecognitionSourceOptions() {
        updateRecognitionSourceOption(wySourceView, "wy".equals(recognitionSource), NETEASE_THEME_COLOR);
        updateRecognitionSourceOption(kgSourceView, "kg".equals(recognitionSource), KUGOU_THEME_COLOR);
        updateAudioInputOptions();
        updateStartButtonIcon();
        if (!isRecording) updateStartBtn("开始识别", false);
    }

    private void updateRecognitionSourceOption(TextView option, boolean active, int themeColor) {
        if (option == null) return;
        android.graphics.drawable.GradientDrawable background = new android.graphics.drawable.GradientDrawable();
        background.setCornerRadius(12);
        background.setColor(active ? themeColor : 0x18AAAAAA);
        option.setTextColor(active ? 0xFFFFFFFF : 0xFF777777);
        option.setBackground(background);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.setMarginStart(8);
        option.setLayoutParams(params);
    }

    private void sendToNeteaseApi(byte[] pcmData) {
        setStatus("正在生成网易云音频指纹...");
        generateNeteaseFingerprint(Base64.encodeToString(pcmData, Base64.NO_WRAP));
    }

    private void sendNeteaseFingerprintToApi(String fingerprint) {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                setStatus("正在请求网易云识曲...");
                String encodedFingerprint = java.net.URLEncoder.encode(fingerprint, "UTF-8");
                URL url = new URL(
                        "https://interface.music.163.com/api/music/audio/match"
                                + "?sessionId=0123456789abcdef"
                                + "&algorithmCode=shazam_v2&duration=3"
                                + "&rawdata=" + encodedFingerprint
                                + "&times=1&decrypt=1"
                );
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("User-Agent", "LX-X Music");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(20000);
                int responseCode = conn.getResponseCode();
                java.io.InputStream input = responseCode >= 200 && responseCode < 300
                        ? conn.getInputStream() : conn.getErrorStream();
                ByteArrayOutputStream responseBaos = new ByteArrayOutputStream();
                if (input != null) {
                    byte[] buffer = new byte[4096];
                    int length;
                    while ((length = input.read(buffer)) != -1) responseBaos.write(buffer, 0, length);
                    input.close();
                }
                String response = responseBaos.toString("UTF-8");
                if (responseCode < 200 || responseCode >= 300 || response.isEmpty()) {
                    setStatus("网易云请求失败: HTTP " + responseCode);
                    updateStartBtn("重新识别", false);
                    return;
                }
                parseNeteaseResults(response);
            } catch (Exception e) {
                Log.e(TAG, "Netease API error", e);
                setStatus("网易云网络错误: " + e.getMessage());
                updateStartBtn("重新识别", false);
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void parseNeteaseResults(String response) throws Exception {
        JSONObject original = new JSONObject(response);
        JSONObject data = original.optJSONObject("data");
        JSONArray originalResults = data == null ? null : data.optJSONArray("result");
        JSONArray normalized = new JSONArray();
        if (originalResults != null) {
            for (int i = 0; i < originalResults.length(); i++) {
                JSONObject item = originalResults.optJSONObject(i);
                JSONObject song = item == null ? null : item.optJSONObject("song");
                if (song == null) continue;
                JSONObject normalizedSong = new JSONObject();
                normalizedSong.put("songname", song.optString("name", "未知"));
                JSONArray artists = song.optJSONArray("artists");
                StringBuilder singer = new StringBuilder();
                if (artists != null) {
                    for (int j = 0; j < artists.length(); j++) {
                        JSONObject artist = artists.optJSONObject(j);
                        if (artist == null) continue;
                        if (singer.length() > 0) singer.append("、");
                        singer.append(artist.optString("name", ""));
                    }
                }
                normalizedSong.put("singername", singer.toString());
                JSONObject album = song.optJSONObject("album");
                normalizedSong.put("album", album == null ? "" : album.optString("name", ""));
                String songId = String.valueOf(song.optLong("id", 0));
                normalizedSong.put("songid", songId);
                normalizedSong.put("source", "wy");
                normalizedSong.put("sourceUrl", "https://music.163.com/song?id=" + songId);
                normalizedSong.put("duration", song.optLong("duration", song.optLong("dt", 0)));
                normalizedSong.put("cover", album == null ? "" : album.optString("picUrl", ""));
                normalizedSong.put("dist", 1);
                normalized.put(normalizedSong);
            }
        }
        JSONObject normalizedResponse = new JSONObject();
        normalizedResponse.put("status", 1);
        normalizedResponse.put("data", normalized);
        parseResults(normalizedResponse.toString(), "wy");
    }

    private String md5(String input) {
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("MD5");
            byte[] digest = md.digest(input.getBytes("UTF-8"));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            Log.e(TAG, "MD5 error", e);
            return "";
        }
    }

    /**
     * 唤起应用到前台
     * 注意：应用已在前台时绝不能再 startActivity 自己 —— MainActivity 是 singleTask，
     * Android 14+ 复用非 stopped 状态的已存在实例会抛
     * IllegalStateException: Can't start activity that is not stopped（闪退）。
     * 该异常在系统回发的 transaction 中抛出，调用处的 try/catch 接不住。
     * 识别悬浮窗是 FLAG_NOT_FOCUSABLE，不会夺走 Activity 焦点，hasWindowFocus 判定可靠。
     */
    private void bringAppToForeground() {
        try {
            Activity currentActivity = getCurrentActivity();
            if (currentActivity != null && currentActivity.hasWindowFocus()) {
                log("应用已在前台，无需唤起");
                return;
            }
            // 应用在后台，通过包名启动
            String packageName = reactContext.getPackageName();
            Intent launchIntent = reactContext.getPackageManager().getLaunchIntentForPackage(packageName);
            if (launchIntent != null) {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                reactContext.startActivity(launchIntent);
                log("已唤起应用到前台");
            }
        } catch (Exception e) {
            Log.e(TAG, "bringAppToForeground failed", e);
            log("唤起应用失败: " + e.getMessage());
        }
    }

    /**
     * 从 JSONObject 中按优先级依次尝试取字符串值，返回第一个非空的值
     * 对应 EchoMusic mapper 中的 pickValue 逻辑
     */
    private String pickString(JSONObject obj, String... keys) {
        for (String key : keys) {
            String val = obj.optString(key, "");
            if (val != null && !val.isEmpty()) return val;
        }
        return "";
    }

    /**
     * 打开酷狗音乐歌曲播放详情页
     * 优先尝试酷狗App深度链接，若未安装则打开酷狗网页版
     */
    private void openKugouSongPage(String hash, String albumId) {
        if (hash == null || hash.isEmpty()) {
            logToJS("hash 为空，无法跳转酷狗音乐");
            return;
        }

        // 构建酷狗网页版歌曲详情URL
        StringBuilder webUrlBuilder = new StringBuilder("https://www.kugou.com/song/#hash=");
        webUrlBuilder.append(hash);
        if (albumId != null && !albumId.isEmpty()) {
            webUrlBuilder.append("&album_id=").append(albumId);
        }
        final String webUrl = webUrlBuilder.toString();

        // 优先尝试酷狗App深度链接
        String deepLink = "kugou://song/play?hash=" + hash;
        if (albumId != null && !albumId.isEmpty()) {
            deepLink += "&album_id=" + albumId;
        }

        try {
            Intent kugouIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(deepLink));
            kugouIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (kugouIntent.resolveActivity(reactContext.getPackageManager()) != null) {
                reactContext.startActivity(kugouIntent);
                logToJS("已打开酷狗音乐App: " + deepLink);
            } else {
                // 酷狗App未安装，回退到网页版
                Intent webIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(webUrl));
                webIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                reactContext.startActivity(webIntent);
                logToJS("酷狗App未安装，已打开网页版: " + webUrl);
            }
        } catch (Exception e) {
            Log.e(TAG, "Open Kugou failed", e);
            logToJS("打开酷狗音乐失败: " + e.getMessage());
            // 最终回退：尝试直接打开网页版
            try {
                Intent webIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(webUrl));
                webIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                reactContext.startActivity(webIntent);
            } catch (Exception ex) {
                Log.e(TAG, "Open web fallback failed", ex);
                logToJS("打开网页版也失败: " + ex.getMessage());
            }
        }
    }

    private void parseResults(String json, String resultSource) {
        log("解析响应...");
        try {
            if (json == null || json.isEmpty()) {
                log("响应为空");
                mainHandler.post(() -> setStatus("响应为空"));
                return;
            }

            JSONObject obj = new JSONObject(json);
            int status = obj.optInt("status", 0);
            log("status=" + status);

            if (status != 1) {
                log("未识别到歌曲 (status != 1)");
                String errorMsg = obj.optString("msg", "未知错误");
                log("错误信息: " + errorMsg);
                mainHandler.post(() -> { setStatus("未识别到歌曲: " + errorMsg); updateStartBtn("开始识别", false); });
                return;
            }

            JSONArray dataArray = obj.optJSONArray("data");
            if (dataArray == null || dataArray.length() == 0) {
                log("data 数组为空");
                mainHandler.post(() -> { setStatus("未识别到歌曲"); updateStartBtn("开始识别", false); });
                return;
            }

            log("识别到 " + dataArray.length() + " 个结果");
            // 打印每条结果的完整JSON用于调试
            for (int i = 0; i < dataArray.length(); i++) {
                logToJS("原始结果[" + i + "]: " + dataArray.getJSONObject(i).toString());
            }
            int count = dataArray.length();
            // [0]=songname, [1]=singername, [2]=album, [3]=dist, [4]=hash, [5]=duration, [6]=albumId, [7]=songId
            final String[][] songs = new String[count][8];

            for (int i = 0; i < count; i++) {
                try {
                    JSONObject item = dataArray.getJSONObject(i);

                    // 歌名：songname > filename > name
                    String songname = pickString(item, "songname", "filename", "name");
                    songs[i][0] = songname.isEmpty() ? "未知" : songname;

                    // 歌手：singername > author_name > singer
                    String singername = pickString(item, "singername", "author_name", "singer");
                    songs[i][1] = singername.isEmpty() ? "未知歌手" : singername;

                    // dist 匹配距离
                    String dist = "0";
                    try {
                        double distVal = item.optDouble("dist", -1);
                        if (distVal >= 0) {
                            dist = String.valueOf(distVal);
                        } else {
                            dist = item.optString("dist", "0");
                        }
                    } catch (Exception e) {
                        dist = item.optString("dist", "0");
                    }
                    songs[i][3] = dist;

                    // hash：hash > hash_128 > FileHash > hash_320 > hash_flac（多字段兜底）
                    String hash = pickString(item, "hash", "hash_128", "FileHash", "hash_320", "hash_flac");
                    songs[i][4] = hash;
                    logToJS("结果[" + i + "] hash提取: hash=" + item.optString("hash", "")
                            + " | hash_128=" + item.optString("hash_128", "")
                            + " | FileHash=" + item.optString("FileHash", "")
                            + " | hash_320=" + item.optString("hash_320", "")
                            + " | hash_flac=" + item.optString("hash_flac", "")
                            + " => 最终=" + hash);

                    // 时长：timelength > timelength_128 > timelength_320 > duration
                    long timeLength = 0;
                    String tlField = pickString(item, "timelength", "timelength_128", "timelength_320", "duration");
                    if (!tlField.isEmpty()) {
                        try { timeLength = Long.parseLong(tlField); } catch (NumberFormatException e) { timeLength = 0; }
                    }
                    if (timeLength == 0) {
                        timeLength = item.optLong("timelength_128", 0);
                    }
                    songs[i][5] = String.valueOf(timeLength);

                    // 专辑信息
                    String album = "";
                    String albumId = "";
                    JSONArray albumArr = item.optJSONArray("album");
                    if (albumArr != null && albumArr.length() > 0) {
                        JSONObject albumObj = albumArr.getJSONObject(0);
                        album = pickString(albumObj, "albumname", "album_name");
                        albumId = pickString(albumObj, "albumid", "album_id");
                    }
                    // 顶层兜底
                    if (album.isEmpty()) album = pickString(item, "album_name", "albumname");
                    if (albumId.isEmpty()) albumId = pickString(item, "album_id", "albumid");
                    songs[i][2] = album;
                    songs[i][6] = albumId;

                    // 网易使用 songid；酷狗兼容历史字段。
                    String songId = pickString(item, "songid", "songId", "song_id", "audio_id", "album_audio_id", "mixsongid");
                    songs[i][7] = songId;

                    logToJS("结果[" + i + "]: " + songs[i][0] + " - " + songs[i][1]
                            + " | album=" + album + " | dist=" + dist
                            + " | hash=" + hash + " | albumId=" + albumId
                            + " | songId=" + songId + " | duration=" + timeLength);
                } catch (Exception e) {
                    log("解析第 " + (i + 1) + " 个结果失败: " + e.getMessage());
                    songs[i][0] = "解析失败";
                    songs[i][1] = "";
                    songs[i][2] = "";
                    songs[i][3] = "";
                }
            }

            final int finalCount = count;
            mainHandler.post(() -> {
                try {
                    if (resultsContainer == null) return;
                    resultsContainer.removeAllViews();

                    // 更新按钮文字（结果数量已在状态文字展示，不重复显示）
                    if (finalCount > 0) {
                        setStatus("识别完成，找到 " + finalCount + " 首歌曲");
                        updateStartBtn("重新识别", false);
                    } else {
                        setStatus("未识别到歌曲，请重试");
                        updateStartBtn("重新识别", false);
                    }

                    for (int i = 0; i < finalCount; i++) {
                        final int idx = i;

                        // 横向布局：封面 + 文字信息
                        LinearLayout row = new LinearLayout(reactContext);
                        row.setOrientation(LinearLayout.HORIZONTAL);
                        row.setPadding(14, 12, 14, 12);
                        row.setGravity(android.view.Gravity.CENTER_VERTICAL);
                        row.setClickable(true);
                        row.setFocusable(true);
                        // 小清新行背景：白色圆角卡片
                        android.graphics.drawable.GradientDrawable rowBg = new android.graphics.drawable.GradientDrawable();
                        rowBg.setCornerRadius(14);
                        rowBg.setColor(0x18AAAAAA); // 极浅灰底
                        row.setBackground(rowBg);
                        LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(
                                LinearLayout.LayoutParams.MATCH_PARENT,
                                LinearLayout.LayoutParams.WRAP_CONTENT
                        );
                        rowParams.topMargin = (i > 0) ? 8 : 0;
                        row.setLayoutParams(rowParams);

                        // 封面图 - 小巧圆角
                        ImageView cover = new ImageView(reactContext);
                        LinearLayout.LayoutParams coverParams = new LinearLayout.LayoutParams(96, 96);
                        coverParams.setMarginEnd(14);
                        cover.setLayoutParams(coverParams);
                        cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
                        // 小清新封面占位
                        android.graphics.drawable.GradientDrawable coverBg = new android.graphics.drawable.GradientDrawable();
                        coverBg.setCornerRadius(10);
                        coverBg.setColor(0xFFF0F0F0); // 浅灰占位
                        cover.setBackground(coverBg);
                        // 加载封面：union_cover > album.sizable_cover > album_sizable_cover > cover
                        String coverUrlRaw = "";
                        try {
                            JSONObject item = dataArray.getJSONObject(i);
                            coverUrlRaw = pickString(item, "union_cover", "album_sizable_cover", "cover", "image");
                            if (coverUrlRaw.isEmpty()) {
                                JSONArray albumArr2 = item.optJSONArray("album");
                                if (albumArr2 != null && albumArr2.length() > 0) {
                                    coverUrlRaw = pickString(albumArr2.getJSONObject(0), "sizable_cover", "cover");
                                }
                            }
                        } catch (Exception ignored) {}
                        final String coverUrl = coverUrlRaw;
                        if (!coverUrl.isEmpty()) {
                            new Thread(() -> {
                                try {
                                    java.net.URL imgUrl = new java.net.URL(coverUrl.replace("{size}", "200"));
                                    java.net.HttpURLConnection imgConn = (java.net.HttpURLConnection) imgUrl.openConnection();
                                    imgConn.setConnectTimeout(5000);
                                    imgConn.setReadTimeout(5000);
                                    java.io.InputStream imgIs = imgConn.getInputStream();
                                    android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeStream(imgIs);
                                    imgIs.close();
                                    imgConn.disconnect();
                                    if (bmp != null) {
                                        mainHandler.post(() -> cover.setImageBitmap(bmp));
                                    }
                                } catch (Exception e) {
                                    Log.e(TAG, "Load cover failed", e);
                                }
                            }).start();
                        }
                        row.addView(cover);

                        // 封面点击事件：在软件内部播放歌曲（与文字区域点击行为一致）
                        cover.setClickable(true);
                        cover.setOnClickListener(v -> {
                            bringAppToForeground();
                            String hash = songs[idx][4];
                            String albumIdStr = songs[idx][6];
                            String songIdStr = songs[idx][7];
                            logToJS("=== 点击封面，播放歌曲 ===");
                            logToJS("歌曲: " + songs[idx][0] + " - " + songs[idx][1]
                                    + " | hash: " + hash + " | albumId: " + albumIdStr
                                    + " | songId: " + songIdStr + " | cover: " + coverUrl);
                            try {
                                WritableMap event = Arguments.createMap();
                                event.putString("action", "play");
                                event.putString("songname", songs[idx][0]);
                                event.putString("singername", songs[idx][1]);
                                event.putString("album", songs[idx][2]);
                                event.putString("hash", songs[idx][4]);
                                event.putString("duration", songs[idx][5]);
                                event.putString("cover", coverUrl);
                                event.putString("albumId", albumIdStr);
                                event.putString("songId", songIdStr);
                                event.putString("source", resultSource);
                                reactContext
                                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                                    .emit("MusicRecognitionEvent", event);
                                logToJS("play 事件已发送到 JS");
                            } catch (Exception e) {
                                Log.e(TAG, "emit play event failed", e);
                                logToJS("emit 失败: " + e.getMessage());
                            }
                        });

                        // 文字区域
                        LinearLayout textArea = new LinearLayout(reactContext);
                        textArea.setOrientation(LinearLayout.VERTICAL);
                        textArea.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

                        TextView songName = new TextView(reactContext);
                        songName.setText(songs[i][0]);
                        songName.setTextSize(15);
                        songName.setTextColor(0xFF444444);
                        songName.setMaxLines(1);
                        songName.setEllipsize(android.text.TextUtils.TruncateAt.END);
                        textArea.addView(songName);

                        TextView artist = new TextView(reactContext);
                        String artistText = songs[i][1] + (songs[i][2].isEmpty() ? "" : " · " + songs[i][2]);
                        artist.setText(artistText);
                        artist.setTextSize(12);
                        artist.setTextColor(0xFFAAAAAA);
                        artist.setMaxLines(1);
                        textArea.addView(artist);

                        // 匹配度
                        try {
                            double distVal = Double.parseDouble(songs[i][3]);
                            if (distVal > 0) {
                                TextView distView = new TextView(reactContext);
                                distView.setText(String.format("%.0f%%", distVal * 100));
                                distView.setTextSize(11);
                                distView.setTextColor(0xFF7EB6FF); // 柔和蓝
                                textArea.addView(distView);
                            }
                        } catch (NumberFormatException e) { /* ignore */ }

                        row.addView(textArea);

                        // 长按复制歌曲名称和作者
                        row.setOnLongClickListener(v -> {
                            String copyText = songs[idx][0] + " - " + songs[idx][1];
                            android.content.ClipboardManager clipboard = (android.content.ClipboardManager) reactContext.getSystemService(Context.CLIPBOARD_SERVICE);
                            android.content.ClipData clip = android.content.ClipData.newPlainText("歌曲信息", copyText);
                            clipboard.setPrimaryClip(clip);
                            android.widget.Toast.makeText(reactContext, "已复制: " + copyText, android.widget.Toast.LENGTH_SHORT).show();
                            return true;
                        });

                        // 点击事件（文字区域）
                        row.setOnClickListener(v -> {
                            bringAppToForeground();
                            logToJS("=== 点击歌曲（文字区域）===");
                            logToJS("歌曲: " + songs[idx][0] + " - " + songs[idx][1]
                                    + " | hash: " + songs[idx][4] + " | albumId: " + songs[idx][6]
                                    + " | songId: " + songs[idx][7] + " | cover: " + coverUrl);
                            try {
                                WritableMap event = Arguments.createMap();
                                event.putString("action", "play");
                                event.putString("songname", songs[idx][0]);
                                event.putString("singername", songs[idx][1]);
                                event.putString("album", songs[idx][2]);
                                event.putString("hash", songs[idx][4]);
                                event.putString("duration", songs[idx][5]);
                                event.putString("cover", coverUrl);
                                event.putString("albumId", songs[idx][6]);
                                event.putString("songId", songs[idx][7]);
                                event.putString("source", resultSource);
                                reactContext
                                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                                    .emit("MusicRecognitionEvent", event);
                                logToJS("play 事件已发送到 JS");
                            } catch (Exception e) {
                                Log.e(TAG, "emit play event failed", e);
                                logToJS("emit 失败: " + e.getMessage());
                            }
                        });

                        resultsContainer.addView(row);

                        // 不再需要分隔线，行间距由 rowParams.topMargin 控制
                    }
                    setStatus("识别完成，共 " + finalCount + " 个结果");
                } catch (Exception e) {
                    Log.e(TAG, "UI update error", e);
                    log("UI 更新错误: " + e.getMessage());
                }
            });

        } catch (Exception e) {
            Log.e(TAG, "Parse error", e);
            log("解析错误: " + e.getClass().getSimpleName() + ": " + e.getMessage());
            log("原始响应: " + (json != null ? json.substring(0, Math.min(json.length(), 200)) : "null"));
            mainHandler.post(() -> {
                setStatus("解析结果失败: " + e.getMessage());
                updateStartBtn("重新识别", false);
            });
        }
    }
}
