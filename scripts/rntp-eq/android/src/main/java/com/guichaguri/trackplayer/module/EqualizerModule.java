package com.guichaguri.trackplayer.module;

import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.audiofx.Equalizer;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

import javax.annotation.Nonnull;

public class EqualizerModule extends ReactContextBaseJavaModule {

    private static final String TAG = "EqualizerModule";

    private int sessionId = 0;

    private AudioTrack keepAliveTrack;
    private int keepAliveSession = 0;

    private boolean playerSessionUnavailable = false;

    private int boundSession = -1;

    private Equalizer equalizer;
    private boolean enabled = false;

    private int[] lastBandLevels = null;
    private static final int BAND_LEVEL_UNSET = Integer.MIN_VALUE;

    private final Handler retryHandler = new Handler(Looper.getMainLooper());
    private Runnable retryRunnable = null;
    private static final long RETRY_DELAY_MS = 400L;
    private static final int MAX_RETRIES = 20;
    private int retryCount = 0;

    public EqualizerModule(ReactApplicationContext reactContext) {
        super(reactContext);
        Log.d(TAG, "EqualizerModule constructed");
        ensureKeepAlive();
    }

    @Nonnull
    @Override
    public String getName() {
        return "EqualizerModule";
    }

    private void ensureKeepAlive() {
        if (keepAliveTrack != null) return;
        try {
            int minBuf = AudioTrack.getMinBufferSize(
                44100, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            int bufSize = Math.max(minBuf, 4096);
            AudioTrack track = new AudioTrack(
                AudioManager.STREAM_MUSIC,
                44100,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufSize,
                AudioTrack.MODE_STREAM
            );
            track.play();
            keepAliveTrack = track;
            keepAliveSession = track.getAudioSessionId();
            Log.d(TAG, "ensureKeepAlive: 保活轨道会话 id=" + keepAliveSession);
        } catch (Throwable t) {
            Log.e(TAG, "ensureKeepAlive 失败（保活轨道无法创建）", t);
        }
    }

    @ReactMethod
    public void setSessionId(int sid) {
        Log.d(TAG, "setSessionId: " + sessionId + " -> " + sid);
        if (sid == sessionId && sid > 0 && equalizer != null && boundSession == sid) {
            Log.d(TAG, "setSessionId: already bound to " + sid + ", skip rebind");
            return;
        }
        sessionId = sid;
        playerSessionUnavailable = false;
        cancelRetry();
        retryCount = 0;
        if (equalizer != null) {
            try {
                equalizer.release();
            } catch (Exception ignored) {
            }
            equalizer = null;
            boundSession = -1;
        }
    }

    private Equalizer getOrCreate() {
        int targetSession;
        if (sessionId > 0 && !playerSessionUnavailable) {
            targetSession = sessionId;
        } else {
            ensureKeepAlive();
            targetSession = keepAliveSession;
        }
        if (targetSession <= 0) {
            IllegalStateException ex = new IllegalStateException(
                "无法创建均衡器：无有效音频会话且保活轨道创建失败");
            Log.e(TAG, "getOrCreate: " + ex.getMessage());
            throw ex;
        }
        if (equalizer == null || boundSession != targetSession) {
            if (equalizer != null) {
                try {
                    equalizer.release();
                } catch (Exception ignored) {
                }
            }
            try {
                Log.d(TAG, "getOrCreate: 创建 Equalizer(priority=0, session=" + targetSession + ")");
                equalizer = new Equalizer(0, targetSession);
                Log.d(TAG, "getOrCreate: 创建成功. numberOfBands=" + equalizer.getNumberOfBands() + " enabled=" + enabled);
                equalizer.setEnabled(enabled);
                replayBandLevels(equalizer);
                short[] range = equalizer.getBandLevelRange();
                Log.d(TAG, "getOrCreate: bandLevelRange=[" + range[0] + "," + range[1] + "]");
                boundSession = targetSession;
                playerSessionUnavailable = false;
                Log.i(TAG, "[EQ-校验] 结论=【实例已创建】 目标会话=" + targetSession
                    + " 播放器会话=" + sessionId
                    + " 与播放流" + (targetSession == sessionId && sessionId > 0 ? "一致(作用于音乐)" : (sessionId <= 0 ? "无播放流(占位会话,无实际效果)" : "不一致(占位会话,无实际效果)")));
            } catch (Throwable t) {
                if (targetSession == sessionId && sessionId > 0 && keepAliveSession > 0) {
                    Log.w(TAG, "getOrCreate: 会话 " + sessionId + " 暂不可挂 EQ（无活跃音频轨道），回退保活轨道", t);
                    playerSessionUnavailable = true;
                    scheduleRetry();
                    try {
                        equalizer = new Equalizer(0, keepAliveSession);
                        equalizer.setEnabled(enabled);
                        equalizer.getBandLevelRange();
                        boundSession = keepAliveSession;
                        Log.d(TAG, "getOrCreate: 已回退到保活轨道会话 " + keepAliveSession);
                        Log.w(TAG, "[EQ-校验] 结论=【无效-未绑定播放流】 播放器会话=" + sessionId
                            + " 实际挂载会话=" + keepAliveSession
                            + " EQ 挂在保活占位轨道，滑块可调但无实际音频效果（等待自动重试挂回播放器会话）");
                        return equalizer;
                    } catch (Throwable t2) {
                        Log.e(TAG, "getOrCreate: 保活轨道回退也失败", t2);
                        equalizer = null;
                        boundSession = -1;
                        playerSessionUnavailable = false;
                        throw t2;
                    }
                }
                Log.e(TAG, "getOrCreate: 创建/初始化 Equalizer 失败！session=" + targetSession, t);
                Log.e(TAG, "[EQ-校验] 结论=【无效-音效实例创建失败】 目标会话=" + targetSession
                    + " 播放器会话=" + sessionId + " 异常=" + t);
                equalizer = null;
                boundSession = -1;
                throw t;
            }
        }
        return equalizer;
    }

    @ReactMethod
    public void getNumberOfBands(Promise promise) {
        try {
            Equalizer eq = getOrCreate();
            int n = (int) eq.getNumberOfBands();
            Log.d(TAG, "getNumberOfBands -> " + n);
            promise.resolve(n);
        } catch (Exception e) {
            Log.e(TAG, "getNumberOfBands 失败", e);
            promise.reject("EQ_ERROR", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void getBandLevelRange(Promise promise) {
        try {
            Equalizer eq = getOrCreate();
            short[] range = eq.getBandLevelRange();
            WritableArray arr = Arguments.createArray();
            arr.pushInt(range[0]);
            arr.pushInt(range[1]);
            Log.d(TAG, "getBandLevelRange -> [" + range[0] + "," + range[1] + "]");
            promise.resolve(arr);
        } catch (Exception e) {
            Log.e(TAG, "getBandLevelRange 失败", e);
            promise.reject("EQ_ERROR", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void getCenterFreq(int band, Promise promise) {
        try {
            Equalizer eq = getOrCreate();
            int f = eq.getCenterFreq((short) band);
            Log.d(TAG, "getCenterFreq(" + band + ") -> " + f);
            promise.resolve(f);
        } catch (Exception e) {
            Log.e(TAG, "getCenterFreq 失败", e);
            promise.reject("EQ_ERROR", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void getBandLevel(int band, Promise promise) {
        try {
            Equalizer eq = getOrCreate();
            int lvl = (int) eq.getBandLevel((short) band);
            Log.d(TAG, "getBandLevel(" + band + ") -> " + lvl);
            promise.resolve(lvl);
        } catch (Exception e) {
            Log.e(TAG, "getBandLevel 失败", e);
            promise.reject("EQ_ERROR", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void setBandLevel(int band, int level) {
        try {
            Equalizer eq = getOrCreate();
            eq.setBandLevel((short) band, (short) level);
            rememberBandLevel(band, level, eq.getNumberOfBands());
        } catch (Exception ignored) {
        }
    }

    /** 记录用户设置过的频段增益，换 Equalizer 实例时可以原样恢复。 */
    private void rememberBandLevel(int band, int level, int bands) {
        if (band < 0 || band >= bands) return;
        if (lastBandLevels == null || lastBandLevels.length != bands) {
            lastBandLevels = new int[bands];
            java.util.Arrays.fill(lastBandLevels, BAND_LEVEL_UNSET);
        }
        lastBandLevels[band] = level;
    }

    /**
     * 新建 Equalizer 实例后把之前保存的增益写回去。
     * AudioFx 的 Equalizer 每个实例的频段设置互不共享，切会话/重建实例后不恢复就会整体归零。
     */
    private void replayBandLevels(Equalizer eq) {
        int[] levels = lastBandLevels;
        if (eq == null || levels == null) return;
        int bands = Math.min(levels.length, eq.getNumberOfBands());
        for (int i = 0; i < bands; i++) {
            if (levels[i] == BAND_LEVEL_UNSET) continue;
            try {
                eq.setBandLevel((short) i, (short) levels[i]);
            } catch (Exception ignored) {
            }
        }
    }

    @ReactMethod
    public void getNumberOfPresets(Promise promise) {
        try {
            Equalizer eq = getOrCreate();
            int n = (int) eq.getNumberOfPresets();
            Log.d(TAG, "getNumberOfPresets -> " + n);
            promise.resolve(n);
        } catch (Exception e) {
            Log.e(TAG, "getNumberOfPresets 失败", e);
            promise.reject("EQ_ERROR", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void getPresetName(int preset, Promise promise) {
        try {
            Equalizer eq = getOrCreate();
            String name = eq.getPresetName((short) preset);
            Log.d(TAG, "getPresetName(" + preset + ") -> " + name);
            promise.resolve(name);
        } catch (Exception e) {
            Log.e(TAG, "getPresetName 失败", e);
            promise.reject("EQ_ERROR", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void usePreset(int preset) {
        try {
            Equalizer eq = getOrCreate();
            boolean userEnabled = this.enabled;
            try {
                eq.setEnabled(true);
                eq.usePreset((short) preset);
            } finally {
                eq.setEnabled(userEnabled);
            }
        } catch (Exception ignored) {
        }
    }

    @ReactMethod
    public void getPresetLevels(int preset, Promise promise) {
        boolean applied = false;
        try {
            Equalizer eq = getOrCreate();
            boolean userEnabled = this.enabled;
            try {
                eq.setEnabled(true);
                try {
                    eq.usePreset((short) preset);
                    applied = true;
                } catch (Exception ue) {
                    Log.w(TAG, "getPresetLevels usePreset 失败（保活会话受限），JS 将回退内置标准曲线", ue);
                }
                int n = (int) eq.getNumberOfBands();
                WritableArray arr = Arguments.createArray();
                for (int i = 0; i < n; i++) {
                    arr.pushInt((int) eq.getBandLevel((short) i));
                }
                WritableMap map = Arguments.createMap();
                map.putBoolean("applied", applied);
                map.putArray("levels", arr);
                Log.d(TAG, "getPresetLevels(" + preset + ") applied=" + applied + " -> " + arr);
                promise.resolve(map);
            } finally {
                try {
                    eq.setEnabled(userEnabled);
                } catch (Exception ignored) {
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "getPresetLevels 失败", e);
            promise.reject("EQ_ERROR", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
        try {
            Equalizer eq = getOrCreate();
            eq.setEnabled(enabled);
        } catch (Exception ignored) {
        }
    }

    @ReactMethod
    public void release() {
        cancelRetry();
        if (equalizer != null) {
            try {
                equalizer.release();
            } catch (Exception ignored) {
            }
            equalizer = null;
        }
        boundSession = -1;
        if (keepAliveTrack != null) {
            try {
                keepAliveTrack.release();
            } catch (Exception ignored) {
            }
            keepAliveTrack = null;
            keepAliveSession = 0;
        }
    }

    private void scheduleRetry() {
        if (sessionId <= 0) return;
        if (retryCount >= MAX_RETRIES) {
            Log.d(TAG, "scheduleRetry: 已达最大重试次数(" + MAX_RETRIES + ")，停止自动重挂播放器会话（保持保活）");
            return;
        }
        if (retryRunnable != null) retryHandler.removeCallbacks(retryRunnable);
        retryRunnable = new Runnable() {
            @Override
            public void run() {
                retryRunnable = null;
                getReactApplicationContext().runOnNativeModulesQueueThread(new Runnable() {
                    @Override
                    public void run() {
                        if (sessionId <= 0) return;
                        retryCount++;
                        Log.d(TAG, "retryPlayerSession: 第 " + retryCount + " 次尝试挂接播放器会话 " + sessionId);
                        playerSessionUnavailable = false;
                        try {
                            getOrCreate();
                        } catch (Throwable t) {
                            Log.e(TAG, "retryPlayerSession 失败", t);
                        }
                    }
                });
            }
        };
        retryHandler.postDelayed(retryRunnable, RETRY_DELAY_MS);
    }

    private void cancelRetry() {
        if (retryRunnable != null) {
            retryHandler.removeCallbacks(retryRunnable);
            retryRunnable = null;
        }
    }
}
