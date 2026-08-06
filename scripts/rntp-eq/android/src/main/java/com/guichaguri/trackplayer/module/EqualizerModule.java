package com.guichaguri.trackplayer.module;

import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.audiofx.Equalizer;
import android.util.Log;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

import javax.annotation.Nonnull;

/**
 * 系统图形均衡器桥接层。
 *
 * 原理：把 android.media.audiofx.Equalizer 绑定到「播放器当前使用的音频会话 id」上，
 * 从而对该会话上播放的音频（本地/在线）施加图形均衡。
 *
 * 为什么绑播放器会话而不是全局混音（session 0）：
 * 早期版本曾绑定全局混音（session 0），但部分设备（尤其定制 ROM）拒绝在 session 0 上
 * 创建 Equalizer 效果，构造即抛 "Cannot initialize effect engine ... Error: -3"，
 * 导致均衡器完全不可用。绑定播放器自身会话是 Android 音乐类 App 的标准做法。
 *
 * 为什么需要「保活音频轨道」（keep-alive AudioTrack）：
 * 系统的 AudioEffect（含 Equalizer）只能挂在「有效音频会话」上，而播放器未播放时
 * 没有有效会话（session = 0）。为了让均衡器界面「永久显示且可调节」——即使当前没有
 * 在播放音乐——本模块维护一条静音的 AudioTrack 常驻播放，用它占位的会话来创建
 * Equalizer。这样：
 *   - 未播放时：EQ 挂在保活轨道会话上，界面照常显示、滑块照常可调（调节会保存，
 *     待播放开始再套用到播放器会话）；
 *   - 播放时：JS 通过 setSessionId(播放器会话) 把 EQ 切到播放器会话，实时作用于音乐；
 *   - 停止后：JS 调 setSessionId(0) 把 EQ 切回保活轨道会话，保持界面常驻。
 *
 * 前提：audio offload 需保持关闭（JS 侧 plugins/player/index.ts 已传 audioOffload:false）。
 * offload 会把解码交给硬件 DSP 并绕过效果链，导致均衡器不生效。
 */
public class EqualizerModule extends ReactContextBaseJavaModule {

    private static final String TAG = "EqualizerModule";

    /** 当前绑定的播放器音频会话 id，由 JS 在播放开始后通过 setSessionId 设置；0 表示使用保活轨道 */
    private int sessionId = 0;

    /** 保活静音轨道（未播放时用于占位会话，使 Equalizer 始终可创建） */
    private AudioTrack keepAliveTrack;
    private int keepAliveSession = 0;

    /** 播放器会话当前暂不可挂 EQ（音频未激活，典型 Error -3），已回退保活；setSessionId 变更或播放开始重置 */
    private boolean playerSessionUnavailable = false;

    /** Equalizer 实例当前实际绑定的会话 id；-1 表示尚未创建 */
    private int boundSession = -1;

    private Equalizer equalizer;
    private boolean enabled = false;

    public EqualizerModule(ReactApplicationContext reactContext) {
        super(reactContext);
        Log.d(TAG, "EqualizerModule constructed");
    }

    @Nonnull
    @Override
    public String getName() {
        return "EqualizerModule";
    }

    /**
     * 确保保活轨道已创建并处于播放状态，返回其会话 id。
     * 该轨道静音（不写入数据）且仅用于占位，不请求音频焦点，不会打断播放器。
     */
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

    /**
     * 设置要绑定的播放器音频会话 id。若与当前不同，则释放旧效果并在下次访问时重建到新会话。
     * 传 >0 表示绑定播放器会话（EQ 作用于音乐）；传 0 表示切回保活轨道会话（界面常驻）。
     */
    @ReactMethod
    public void setSessionId(int sid) {
        Log.d(TAG, "setSessionId: " + sessionId + " -> " + sid);
        sessionId = sid;
        // 会话变更后允许重新尝试挂接播放器会话（清除"暂不可用"标记）
        playerSessionUnavailable = false;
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
        // 目标会话：有播放器会话用播放器，否则用保活轨道会话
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
                short[] range = equalizer.getBandLevelRange();
                Log.d(TAG, "getOrCreate: bandLevelRange=[" + range[0] + "," + range[1] + "]");
                boundSession = targetSession;
                playerSessionUnavailable = false;
            } catch (Throwable t) {
                // 播放器会话存在但当前无活跃音频轨道（典型 Error: -3 / INVALID_OPERATION）：
                // 系统 Equalizer 只能挂在正在出声的会话上。回退到保活静音轨道会话，
                // 保证调音板仍可显示与调节；待播放开始 onStateChange 会重新 setSessionId 挂回播放器会话。
                if (sessionId > 0 && keepAliveSession > 0 && targetSession == sessionId) {
                    Log.w(TAG, "getOrCreate: 会话 " + sessionId + " 暂不可挂 EQ（音频未激活），回退保活轨道", t);
                    playerSessionUnavailable = true;
                    ensureKeepAlive();
                    try {
                        equalizer = new Equalizer(0, keepAliveSession);
                        equalizer.setEnabled(enabled);
                        equalizer.getBandLevelRange();
                        boundSession = keepAliveSession;
                        Log.d(TAG, "getOrCreate: 已回退到保活轨道会话 " + keepAliveSession);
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
        } catch (Exception ignored) {
            // 会话未激活或效果不可用时设置会失败，忽略（配置已存于 storage）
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
            // 应用预设需要 EQ 处于 enabled；临时启用，结束恢复用户开关意图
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

    /**
     * 原子操作：应用指定预设并立即读回所有频段的增益值返回给 JS。
     * 必须在原生同步完成，避免「usePreset 后跨桥 await getBandLevel 期间，
     * 实例被 setSessionId 释放」导致的读回失败（表现为点击预设滑块不切换）。
     * 注意：部分 ROM 在 EQ disabled 时 usePreset 会抛异常或不更新内部 band levels，
     * 故临时启用 EQ 完成预设应用与读回，最后恢复到用户设置的 enabled 状态（尊重开关意图）。
     */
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
                    // 保活会话（未播放时）上部分 ROM 限制 usePreset，仅降级不中断读回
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
}
