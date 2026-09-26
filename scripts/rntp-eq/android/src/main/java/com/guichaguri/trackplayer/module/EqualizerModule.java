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

    // ===== 曲线记忆：实例重挂后自动重放（对齐 AudioFxModule 的 applyAllStates 模式）=====
    // 根因：播放开始的 Playing/Paused 瞬间音频尚未真正出声，new Equalizer(播放器会话)
    // 抛 Error:-3 → 回退保活轨道，JS 下发的曲线全部落在保活实例上（对音乐无效）；
    // scheduleRetry 稍后把 EQ 重挂回播放器会话时，新实例只恢复了 enabled、曲线是平直的
    // ——表现为「启动后均衡器开着却无效果，打开设置页重新下发曲线时才突然生效并爆响」。
    // 这里记住最近一次下发的频段曲线，getOrCreate 每次新建实例后原样重放。
    private int[] lastBandLevels = null;
    /** 曲线数组中尚未记录过的频段填充值（0 是合法增益，不能用 0 占位） */
    private static final int BAND_LEVEL_UNSET = Integer.MIN_VALUE;

    // ===== 播放器会话挂接自动重试（音频未激活时回退保活，激活后自动迁移回去）=====
    // 解决「打包后均衡器失效」根因之一：播放开始瞬间 JS 调用 setSessionId(播放器会话)
    // 时，media3 后台可能尚未给 ExoPlayer 生成非零 audio session，getOrCreate 在
    // 播放器会话上 new Equalizer 抛 Error:-3，于是永久回退到保活静音轨道（界面可调、
    // 听感全无）。补齐自动重试后，一旦 playout 真正出声，原生会在后台把 EQ 挂回播放器会话。
    private final Handler retryHandler = new Handler(Looper.getMainLooper());
    private Runnable retryRunnable = null;
    private static final long RETRY_DELAY_MS = 400L;
    private static final int MAX_RETRIES = 20;
    private int retryCount = 0;

    public EqualizerModule(ReactApplicationContext reactContext) {
        super(reactContext);
        Log.d(TAG, "EqualizerModule constructed");
        // ⚠️ 预建保活轨道：播放器会话被 generateAudioSessionId() 永久固定后，
        // 即使未播放 getAudioSessionId() 也返回非零 id，EQ 会误以为会话有效而 new Equalizer(播放器会话)。
        // 但系统 Equalizer 只能挂在「正在出声」的会话上，暂停/停止时挂播放器会话必抛 Error -3。
        // 之前保活轨道只在出现 -3 时才延迟创建，若此时尚未创建（keepAliveSession==0）则兜底进不去，
        // EQ 直接抛异常初始化失败（表现为重启后生效、操作一段时间后失效且 reload 也失败）。
        // 故这里预先创建保活轨道，使 keepAliveSession 稳定非零，任何 -3 都能立刻回退到保活占位。
        ensureKeepAlive();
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
        // 已绑定同一播放器会话且实例在位：直接跳过释放重建。
        // 原实现无条件 release——设置页每次挂载都会把正在生效的 EQ 释放再重建，
        // 曲线瞬时跳变即「打开播放设置瞬间爆响又恢复」；重挂还会丢曲线（见 lastBandLevels）。
        if (sid == sessionId && sid > 0 && equalizer != null && boundSession == sid) {
            Log.d(TAG, "setSessionId: already bound to " + sid + ", skip rebind");
            return;
        }
        sessionId = sid;
        // 会话变更后允许重新尝试挂接播放器会话（清除"暂不可用"标记）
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
                // 新实例曲线是平直的：重放最近一次下发的曲线（重挂后不丢音效，见 lastBandLevels 注释）
                replayBandLevels(equalizer);
                short[] range = equalizer.getBandLevelRange();
                Log.d(TAG, "getOrCreate: bandLevelRange=[" + range[0] + "," + range[1] + "]");
                boundSession = targetSession;
                playerSessionUnavailable = false;
                // [EQ-校验] 结论：实例已创建并绑定到目标会话（播放器会话或保活占位）
                Log.i(TAG, "[EQ-校验] 结论=【实例已创建】 目标会话=" + targetSession
                    + " 播放器会话=" + sessionId
                    + " 与播放流" + (targetSession == sessionId && sessionId > 0 ? "一致(作用于音乐)" : (sessionId <= 0 ? "无播放流(占位会话,无实际效果)" : "不一致(占位会话,无实际效果)")));
            } catch (Throwable t) {
                // ⚠️ 播放器会话存在但当前无活跃音频轨道（典型 Error: -3 / INVALID_OPERATION）：
                // 系统 Equalizer 只能挂在正在出声的会话上。getAudioSessionId() 被 generateAudioSessionId()
                // 永久固定非零，暂停/停止时仍返回有效 id，但该会话此刻无音频输出，挂 EQ 必抛 -3。
                // 无条件回退到保活静音轨道会话（构造时已预建，keepAliveSession 稳定非零），
                // 保证调音板始终可显示与调节、EQ 永不硬失败；待播放开始自动重试挂回播放器会话。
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
                        // [EQ-校验] 结论：EQ 挂在保活占位会话上，界面可调但不作用于播放流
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
                // [EQ-校验] 结论：实例创建失败（典型 Error:-3 / ROM 兼容问题）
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

    /**
     * 播放器会话暂不可挂（音频未激活，典型 Error -3）时，安排自动重试：
     * 一旦音频开始出声，原生会在延迟后重新尝试把均衡器挂回播放器会话。
     * 彻底解决「播放开始瞬间 session 尚未就绪导致 EQ 永久停留在保活静音轨道」的失效问题。
     */
    private void scheduleRetry() {
        if (sessionId <= 0) return;            // 已切回保活，无需重试
        if (retryCount >= MAX_RETRIES) {
            Log.d(TAG, "scheduleRetry: 已达最大重试次数(" + MAX_RETRIES + ")，停止自动重挂播放器会话（保持保活）");
            return;
        }
        if (retryRunnable != null) retryHandler.removeCallbacks(retryRunnable);
        retryRunnable = new Runnable() {
            @Override
            public void run() {
                retryRunnable = null;
                // ⚠️ Handler 跑在主线程，而各 @ReactMethod 跑在 RN 原生模块队列线程。
                // equalizer / boundSession 等字段若被两个线程同时读写，可能「一边 release、一边正在用」而崩溃。
                // 故这里只用 Handler 计时，真正的重挂工作 post 回原生模块线程，保持单线程串行。
                getReactApplicationContext().runOnNativeModulesQueueThread(new Runnable() {
                    @Override
                    public void run() {
                        if (sessionId <= 0) return;    // 期间已切回保活
                        retryCount++;
                        Log.d(TAG, "retryPlayerSession: 第 " + retryCount + " 次尝试挂接播放器会话 " + sessionId);
                        playerSessionUnavailable = false; // 允许 getOrCreate 重新尝试播放器会话
                        try {
                            getOrCreate();              // 重新尝试；仍不可挂会再次回退保活并重排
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
