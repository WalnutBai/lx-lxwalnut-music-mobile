package com.lxwalnut.music.mobile.audiofx;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.audiofx.AudioEffect;
import android.media.audiofx.BassBoost;
import android.media.audiofx.DynamicsProcessing;
import android.media.audiofx.LoudnessEnhancer;
import android.media.Spatializer;
import android.media.audiofx.PresetReverb;
import android.media.audiofx.Virtualizer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.bridge.Arguments;

import javax.annotation.Nonnull;

import androidx.annotation.NonNull;

/**
 * 系统音频特效（第一档）桥接层。全部基于 android.media.audiofx.* 公开 API，挂载到「播放器当前音频会话」上。
 *
 * 会话策略复制自 EqualizerModule：
 *   - 播放时 JS 通过 setSessionId(播放器会话) 把效果挂到音乐会话，实时生效；
 *   - 未播放时 JS 传 0，模块用一条静音的 keep-alive AudioTrack 占位会话，使效果始终可创建与调节。
 * 前提：audioOffload 已关闭（plugins/player/index.ts 已传 false），否则效果链被绕过。
 */
public class AudioFxModule extends ReactContextBaseJavaModule {

    private static final String TAG = "AudioFxModule";

    /** 当前绑定的播放器音频会话 id，由 JS 在播放开始后通过 setSessionId 设置；0 表示使用保活轨道 */
    private int sessionId = 0;

    /** 保活静音轨道（未播放时用于占位会话，使 AudioEffect 始终可创建） */
    private AudioTrack keepAliveTrack;
    private int keepAliveSession = 0;

    /** 效果实例当前统一绑定的会话 id；-1 表示尚未创建 */
    private int boundSession = -1;

    // ===== 效果实例 =====
    private BassBoost bassBoost;          // 低音
    private Virtualizer virtualizer;      // 立体声宽度
    private LoudnessEnhancer loudnessEnhancer; // 等响度
    private PresetReverb presetReverb;    // 混响
    private DynamicsProcessing trebleDp;  // 高音：DynamicsProcessing 的 postEq 高频提升（两段 peak 近似搁架，类型不同于 Equalizer，可与图形 EQ 同会话共存）
    // 系统空间音频为 AudioManager 级，不挂会话，单独持有 Spatializer

    // ===== 各效果启用/参数状态（实例重建后需重新下发）=====
    private boolean bassEnabled = false;
    private int bassStrength = 0;                 // 0~1000
    private boolean virtualizerEnabled = false;
    private int virtualizerStrength = 0;          // 0~1000
    private boolean loudnessEnabled = false;
    private int loudnessGain = 0;                 // millibel
    private boolean reverbEnabled = false;
    private int reverbPreset = 0;                 // PresetReverb.PRESET_*
    private boolean trebleEnabled = false;
    private int trebleMb = 0;                     // 高音增益 millibel，作用于最高频段
    private int trebleChannelCount = 0;           // trebleDp 实际创建时的声道数（下发频段时按此循环，避免越界）

    /** 播放器会话当前暂不可挂效果（音频未激活，典型 Error -3），已回退保活；setSessionId 变更重置 */
    private boolean playerSessionUnavailable = false;

    // ===== 播放器会话挂接自动重试（音频未激活时回退保活，激活后自动迁移回去）=====
    private final Handler retryHandler = new Handler(Looper.getMainLooper());
    private Runnable retryRunnable = null;
    private static final long RETRY_DELAY_MS = 400L;
    private static final int MAX_RETRIES = 15;
    private int retryCount = 0;

    /**
     * 高音诊断回读的延迟调度器。
     *
     * ⚠️ 诊断回读本身没问题，问题是它的**频率**：一次回读要做 声道数 × 12 次
     * getPostEqBandByChannelIndex() 跨进程读取并打印同样多的 logcat 行。
     * 用户拖动滑块时每秒会触发几十次 applyTreble()，等于每秒上千次 binder 调用 + 上千行日志，
     * 足以把音频线程和 logcat 打满，表现为滑块渲染延迟数秒、松手后位置回跳。
     *
     * 解决办法是「延迟到手停下来再回读」：每次 applyTreble 都撤销上一个待执行的回读任务并重排，
     * 拖动过程中一次都不会执行，停手 TREBLE_DIAG_DELAY_MS 后统一输出一次**最终生效状态**的完整回读。
     * 诊断信息一条不少，而且比原来刷屏几百行更容易看。
     */
    private final Handler diagHandler = new Handler(Looper.getMainLooper());
    private Runnable trebleDiagTask;
    /** 停止调节多久后输出完整诊断回读（毫秒） */
    private static final long TREBLE_DIAG_DELAY_MS = 400L;

    /**
     * 高音搁架的频段划分（数组元素 = 该频段处理的「最高频率」Hz，即 EqBand 的 cutoffFrequency 语义）。
     *
     * ⚠️⚠️ 电流声真因（已对照 AOSP dsp/DPFrequency.cpp 源码确认，务必勿改回少量频段）：
     * DynamicsProcessing 的 EQ 是「频域 FFT 逐 bin 乘增益」实现，不是时域 biquad：
     *     bp.binStop = (int)(0.5 + bp.freqCutoffHz * mBlockSize / mSamplingRate);
     *     binNext    = pEqBandParams->binStop + 1;   // 下一段紧接上一段，边界无交叠、无插值
     * 即相邻频段的增益在 bin 边界上**直接硬跳变**，引擎不做任何平滑。
     * 频域上的一个增益台阶，等价于时域一条极长的 sinc 冲激响应；一旦其长度超过
     * overlap-add 的窗长，就产生循环卷积混叠（time-domain aliasing），
     * 听感就是「一开高音就有电流 / 嘶嘶 / 毛刺」。
     *
     * 因此高音**绝不能**用「低频段 0dB + 高频段 +12dB」这种两段结构（那是 12dB 的硬台阶），
     * 必须用足够多的频段把增益曲线铺成平滑斜坡，使单段跳变足够小（本配置下 ≤ 约 2dB）。
     *
     * 另注：最后一段 cutoff 必须顶到 Nyquist 附近。因为超出最后一段 cutoff 的 bin
     * 增益因子保持 1.0（直通），若最高段停在 12kHz，12kHz 处会再出现一个「掉回 0dB」的
     * 反向台阶，等于制造第二个噪声源。24000Hz 可同时覆盖 44.1k/48k 两种采样率
     * （引擎侧有 k < mHalfFFTSize 保护，超出部分自动忽略，不会越界）。
     */
    private static final float[] TREBLE_BAND_CUTOFF_HZ = {
        2000.0f, 2600.0f, 3300.0f, 4200.0f, 5300.0f, 6700.0f,
        8400.0f, 10600.0f, 13400.0f, 16000.0f, 19000.0f, 24000.0f
    };
    /** 高音 postEq 频段数量（必须与 Config.Builder 中的 postEqBandCount 一致） */
    private static final int TREBLE_BAND_COUNT = TREBLE_BAND_CUTOFF_HZ.length;
    /** 搁架过渡区下限：几何中心低于此频率的频段增益恒为 0（不影响人声与中频） */
    private static final float TREBLE_RAMP_START_HZ = 2000.0f;
    /** 搁架过渡区上限：几何中心高于此频率的频段施加全额用户增益 */
    private static final float TREBLE_RAMP_END_HZ = 16000.0f;
    /** 高音增益钳位范围（dB），与 JS 滑块 -1200~1200 毫贝一致 */
    private static final float TREBLE_MAX_DB = 12.0f;

    /**
     * 计算第 index 段应施加的增益权重（0=完全不提升，1=施加全额用户增益）。
     * 以频段的**几何中心频率**在对数频率轴上做升余弦（raised-cosine）过渡，
     * 保证曲线两端一阶导数为 0，相邻段权重差最小，从而把频域跳变压到最低。
     */
    private static float trebleBandWeight(int index) {
        float lower = index == 0 ? 20.0f : TREBLE_BAND_CUTOFF_HZ[index - 1];
        float upper = TREBLE_BAND_CUTOFF_HZ[index];
        float center = (float) Math.sqrt(lower * upper);
        if (center <= TREBLE_RAMP_START_HZ) return 0.0f;
        if (center >= TREBLE_RAMP_END_HZ) return 1.0f;
        double t = Math.log(center / TREBLE_RAMP_START_HZ)
                 / Math.log(TREBLE_RAMP_END_HZ / TREBLE_RAMP_START_HZ);
        return (float) (0.5 - 0.5 * Math.cos(Math.PI * t));
    }

    public AudioFxModule(ReactApplicationContext reactContext) {
        super(reactContext);
        Log.d(TAG, "AudioFxModule constructed");
    }

    @Nonnull
    @Override
    public String getName() {
        return "AudioFxModule";
    }

    // ===================== 会话 / keep-alive =====================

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

    private int resolveTargetSession() {
        int target = sessionId > 0 ? sessionId : 0;
        if (target <= 0) {
            ensureKeepAlive();
            target = keepAliveSession;
        }
        return target;
    }

    /**
     * 切换会话：释放所有挂会话的效果实例，下次访问时按新会话重建。
     * 系统空间音频不挂会话，不在此列。
     */
    @ReactMethod
    public void setSessionId(int sid) {
        Log.d(TAG, "setSessionId: " + sessionId + " -> " + sid);
        sessionId = sid;
        cancelRetry();
        retryCount = 0;
        playerSessionUnavailable = false;
        releaseSessionEffects();
    }

    private void releaseSessionEffects() {
        // 撤销尚未执行的高音诊断回读任务，避免它在效果实例已释放后才触发（读到空实例或已失效句柄）
        if (trebleDiagTask != null) {
            diagHandler.removeCallbacks(trebleDiagTask);
            trebleDiagTask = null;
        }
        safeRelease(bassBoost); bassBoost = null;
        safeRelease(virtualizer); virtualizer = null;
        safeRelease(loudnessEnhancer); loudnessEnhancer = null;
        safeRelease(presetReverb); presetReverb = null;
        safeRelease(trebleDp); trebleDp = null;
        trebleChannelCount = 0;
        boundSession = -1;
    }

    private void safeRelease(AudioEffect fx) {
        if (fx != null) {
            try { fx.release(); } catch (Exception ignored) {}
        }
    }

    /**
     * 确保目标会话上的各效果实例已创建，并下发已保存的启用/参数状态。
     * 会话策略：优先挂播放器会话；若播放器会话暂不可用（音频未激活，典型 Error -3），
     * 则回退到保活静音轨道会话使效果可创建/调节，并安排自动重试挂回播放器会话
     * （音频开始出声后原生自动迁移，无需重启）。
     */
    private void ensureEffects() {
        if (sessionId > 0 && !playerSessionUnavailable) {
            try {
                ensureEffectsOn(sessionId);
                return;
            } catch (Exception e) {
                Log.w(TAG, "ensureEffects: 播放器会话 " + sessionId + " 暂不可用（音频未激活），回退保活轨道并重试", e);
                // [AudioFx-校验] 结论：播放器会话上创建音效失败，回退保活占位
                Log.w(TAG, "[AudioFx-校验] 结论=【无效-未绑定播放流】 播放器会话=" + sessionId
                    + " 实例创建失败，回退保活占位轨道，无实际音频效果（等待自动重试）");
                playerSessionUnavailable = true;
                schedulePlayerRetry();
            }
        }
        // 回退 / 默认：保活轨道会话
        try {
            ensureEffectsOn(resolveKeepAliveSession());
        } catch (Exception e) {
            Log.e(TAG, "ensureEffects: 保活轨道会话上创建音效也失败", e);
            // [AudioFx-校验] 结论：实例创建失败（典型 Error:-3 / ROM 兼容问题）
            Log.e(TAG, "[AudioFx-校验] 结论=【无效-音效实例创建失败】 保活会话与播放器会话均创建失败");
        }
    }

    /** 在指定会话上创建/复用各效果实例并下发状态；任一效果构造抛错则整体抛出（供外层决定回退） */
    private void ensureEffectsOn(int target) throws Exception {
        if (target <= 0) {
            IllegalStateException ex = new IllegalStateException("无法创建音效：无有效音频会话且保活轨道创建失败");
            Log.e(TAG, "ensureEffectsOn: " + ex.getMessage());
            return;
        }
        // 是否发生了「会话切换」或「实例新建」。
        // ⚠️ 只有真正重建过实例时才需要重新下发全部状态。
        // 原实现无条件调用 applyAllStates()，而 setBassEnabled/setTrebleEnabled 等每个入口都会先调
        // ensureEffects()，于是界面上任意一次开关或滑动都会把 5 个音效全部重跑一遍
        // （单次滑动帧被放大成 25 次效果下发 + 上百行日志），是音效页卡顿的主要放大器。
        boolean rebuilt = false;
        if (boundSession != target) {
            releaseSessionEffects();
            rebuilt = true;
        }
        // ⚠️ 关键修复：效果改为「启用的才持有实例，关闭的立刻释放」。
        // 原实现一次性把全部效果实例化常驻在会话上（关闭也只是 setEnabled(false)），
        // 实例仍占着音频效果链的槽位。当与 EqualizerModule 共用同一播放器会话(4001)时，
        // 音效链被挤满 → Equalizer 构造抛 Error -3 初始化失败（均衡器完全不可用）。
        // 现在关闭的音效彻底 release()，把槽位让给均衡器，避免冲突。
        if (bassEnabled && bassBoost == null) {
            try { bassBoost = new BassBoost(0, target); rebuilt = true; }
            catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 BassBoost 失败", e); throw e; }
        } else if (!bassEnabled && bassBoost != null) {
            safeRelease(bassBoost); bassBoost = null; rebuilt = true;
        }
        if (virtualizerEnabled && virtualizer == null) {
            try { virtualizer = new Virtualizer(0, target); rebuilt = true; }
            catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 Virtualizer 失败", e); throw e; }
        } else if (!virtualizerEnabled && virtualizer != null) {
            safeRelease(virtualizer); virtualizer = null; rebuilt = true;
        }
        if (loudnessEnabled && loudnessEnhancer == null) {
            try { loudnessEnhancer = new LoudnessEnhancer(target); rebuilt = true; }
            catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 LoudnessEnhancer 失败", e); throw e; }
        } else if (!loudnessEnabled && loudnessEnhancer != null) {
            safeRelease(loudnessEnhancer); loudnessEnhancer = null; rebuilt = true;
        }
        if (reverbEnabled && presetReverb == null) {
            try { presetReverb = new PresetReverb(0, target); rebuilt = true; }
            catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 PresetReverb 失败", e); throw e; }
        } else if (!reverbEnabled && presetReverb != null) {
            safeRelease(presetReverb); presetReverb = null; rebuilt = true;
        }
        // 高音(DynamicsProcessing)已自界面移除，仅在 trebleEnabled 为真时才会创建；
        // 当前 JS 永不启用，故此处保持休眠（不实例化、不占链槽位）。
        if (trebleEnabled && trebleDp == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try { trebleDp = createTrebleDp(target); rebuilt = true; }
            catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 trebleDp 失败", e); throw e; }
        } else if (!trebleEnabled && trebleDp != null) {
            safeRelease(trebleDp); trebleDp = null; trebleChannelCount = 0; rebuilt = true;
        }
        boundSession = target;
        if (!rebuilt) return; // 实例状态无变化，无需任何下发与日志，保证调节路径足够轻
        Log.d(TAG, "ensureEffects: 目标会话=" + target
            + " | 实例 BassBoost=" + (bassBoost != null)
            + " Virtualizer=" + (virtualizer != null)
            + " Loudness=" + (loudnessEnhancer != null)
            + " Reverb=" + (presetReverb != null)
            + " TrebleDP=" + (trebleDp != null));
        // [AudioFx-校验] 结论：实例已创建并绑定到目标会话
        Log.i(TAG, "[AudioFx-校验] 结论=【实例已创建】 目标会话=" + target
            + " 播放器会话=" + sessionId
            + " 与播放流" + (target == sessionId && sessionId > 0 ? "一致(作用于音乐)" : (sessionId <= 0 ? "无播放流(占位会话,无实际效果)" : "不一致(占位会话,无实际效果)")));
        applyAllStates();
    }

    private void applyAllStates() {
        applyBass();
        applyVirtualizer();
        applyLoudness();
        applyReverb();
        applyTreble();
        Log.d(TAG, "=== 当前音效状态汇总 === Bass=" + bassEnabled
            + " Vir=" + virtualizerEnabled + " Loud=" + loudnessEnabled
            + " Rev=" + reverbEnabled + " Tre=" + trebleEnabled
            + " | 绑定会话=" + boundSession);
    }

    // ===================== 系统空间音频（AudioManager 级，不挂会话）=====================

    private Spatializer getSpatializer() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null;
        try {
            AudioManager am = (AudioManager) getReactApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return null;
            return am.getSpatializer();
        } catch (Exception e) {
            Log.e(TAG, "getSpatializer 失败", e);
            return null;
        }
    }

    @ReactMethod
    public void isSpatializerAvailable(Promise promise) {
        try {
            Spatializer s = getSpatializer();
            promise.resolve(s != null && s.isAvailable());
        } catch (Exception e) {
            Log.e(TAG, "isSpatializerAvailable 失败", e);
            promise.resolve(false);
        }
    }

    @ReactMethod
    public void setSpatializerEnabled(boolean enabled) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return;
        Spatializer s = getSpatializer();
        if (s == null || !s.isAvailable()) return;
        // 系统空间音频由系统/耳机类型与播放器 AudioAttributes 决定，应用层无法直接开关。
        // 此处仅记录用户意图，实际声效在播放器设置 spatialization behavior 时生效。
        Log.d(TAG, "setSpatializerEnabled 意图(" + enabled + ")：系统空间音频由系统控制，应用层不可直接开关");
    }

    // ===================== 低音 BassBoost =====================

    @ReactMethod
    public void setBassEnabled(boolean enabled) {
        bassEnabled = enabled;
        ensureEffects();
        if (bassBoost != null) {
            try {
                bassBoost.setEnabled(enabled);
                if (enabled) bassBoost.setStrength((short) clamp(bassStrength, 0, 1000));
            } catch (Exception e) { Log.e(TAG, "setBassEnabled 失败", e); }
        }
    }

    @ReactMethod
    public void setBassStrength(int strength) {
        bassStrength = clamp(strength, 0, 1000);
        if (bassEnabled && bassBoost != null) {
            try { bassBoost.setStrength((short) bassStrength); } catch (Exception e) { Log.e(TAG, "setBassStrength 失败", e); }
        }
    }

    private void applyBass() {
        if (bassBoost == null) return;
        try {
            bassBoost.setEnabled(bassEnabled);
            if (bassEnabled) bassBoost.setStrength((short) bassStrength);
            Log.d(TAG, "音效状态 BassBoost: enabled=" + bassBoost.getEnabled()
                + " strength=" + bassBoost.getRoundedStrength() + "/1000" + " 绑定会话=" + boundSession);
        } catch (Exception e) { Log.e(TAG, "applyBass 失败", e); }
    }

    // ===================== 立体声宽度 Virtualizer =====================

    @ReactMethod
    public void setVirtualizerEnabled(boolean enabled) {
        virtualizerEnabled = enabled;
        ensureEffects();
        if (virtualizer != null) {
            try {
                virtualizer.setEnabled(enabled);
                if (enabled) virtualizer.setStrength((short) clamp(virtualizerStrength, 0, 1000));
            } catch (Exception e) { Log.e(TAG, "setVirtualizerEnabled 失败", e); }
        }
    }

    @ReactMethod
    public void setVirtualizerStrength(int strength) {
        virtualizerStrength = clamp(strength, 0, 1000);
        if (virtualizerEnabled && virtualizer != null) {
            try { virtualizer.setStrength((short) virtualizerStrength); } catch (Exception e) { Log.e(TAG, "setVirtualizerStrength 失败", e); }
        }
    }

    private void applyVirtualizer() {
        if (virtualizer == null) return;
        try {
            virtualizer.setEnabled(virtualizerEnabled);
            if (virtualizerEnabled) virtualizer.setStrength((short) virtualizerStrength);
            Log.d(TAG, "音效状态 Virtualizer: enabled=" + virtualizer.getEnabled()
                + " strength=" + virtualizer.getRoundedStrength() + "/1000" + " 绑定会话=" + boundSession);
        } catch (Exception e) { Log.e(TAG, "applyVirtualizer 失败", e); }
    }

    // ===================== 等响度 LoudnessEnhancer =====================

    @ReactMethod
    public void setLoudnessEnabled(boolean enabled) {
        loudnessEnabled = enabled;
        ensureEffects();
        if (loudnessEnhancer != null) {
            try {
                loudnessEnhancer.setEnabled(enabled);
                if (enabled) loudnessEnhancer.setTargetGain(loudnessGain);
            } catch (Exception e) { Log.e(TAG, "setLoudnessEnabled 失败", e); }
        }
    }

    @ReactMethod
    public void setLoudnessGain(int millibel) {
        loudnessGain = millibel;
        if (loudnessEnabled && loudnessEnhancer != null) {
            try { loudnessEnhancer.setTargetGain(loudnessGain); } catch (Exception e) { Log.e(TAG, "setLoudnessGain 失败", e); }
        }
    }

    private void applyLoudness() {
        if (loudnessEnhancer == null) return;
        try {
            loudnessEnhancer.setEnabled(loudnessEnabled);
            if (loudnessEnabled) loudnessEnhancer.setTargetGain(loudnessGain);
            Log.d(TAG, "音效状态 LoudnessEnhancer: enabled=" + loudnessEnhancer.getEnabled()
                + " targetGain=" + loudnessEnhancer.getTargetGain() + "mB" + " 绑定会话=" + boundSession);
        } catch (Exception e) { Log.e(TAG, "applyLoudness 失败", e); }
    }

    // ===================== 混响 PresetReverb =====================

    @ReactMethod
    public void setReverbEnabled(boolean enabled) {
        reverbEnabled = enabled;
        ensureEffects();
        if (presetReverb != null) {
            try {
                presetReverb.setEnabled(enabled);
                if (enabled) presetReverb.setPreset((short) reverbPreset);
            } catch (Exception e) { Log.e(TAG, "setReverbEnabled 失败", e); }
        }
    }

    @ReactMethod
    public void setReverbPreset(int preset) {
        reverbPreset = preset;
        if (reverbEnabled && presetReverb != null) {
            try { presetReverb.setPreset((short) reverbPreset); } catch (Exception e) { Log.e(TAG, "setReverbPreset 失败", e); }
        }
    }

    @ReactMethod
    public void getReverbPresets(Promise promise) {
        // PresetReverb 预设为标准固定枚举，直接返回（含中文名）
        WritableArray names = Arguments.createArray();
        WritableArray values = Arguments.createArray();
        String[] list = { "关闭", "小房间", "中房间", "大房间", "中大厅", "大厅", "板式" };
        for (int i = 0; i < list.length; i++) {
            names.pushString(list[i]);
            values.pushInt(i);
        }
        WritableMap map = Arguments.createMap();
        map.putArray("names", names);
        map.putArray("values", values);
        promise.resolve(map);
    }

    private void applyReverb() {
        if (presetReverb == null) return;
        try {
            presetReverb.setEnabled(reverbEnabled);
            if (reverbEnabled) presetReverb.setPreset((short) reverbPreset);
            Log.d(TAG, "音效状态 PresetReverb: enabled=" + presetReverb.getEnabled()
                + " preset=" + presetReverb.getPreset() + " 绑定会话=" + boundSession);
        } catch (Exception e) { Log.e(TAG, "applyReverb 失败", e); }
    }

    // ===================== 高音（DynamicsProcessing 的 postEq 高频提升，类型不同于 Equalizer，可与图形 EQ 同会话共存）=====================

    @ReactMethod
    public void setTrebleEnabled(boolean enabled) {
        trebleEnabled = enabled;
        Log.d(TAG, "setTrebleEnabled 入口: enabled=" + enabled
            + " trebleDp=" + (trebleDp == null ? "null" : "exist")
            + " trebleChannelCount=" + trebleChannelCount
            + " boundSession=" + boundSession
            + " sdk=" + Build.VERSION.SDK_INT);
        ensureEffects();
        // 必须先把频段配置下发完毕，再由 applyTreble 内部统一 setEnabled。
        // 不可在此处提前 setEnabled(true)：一旦后续频段下发抛异常，就会留下一个「已启用但未配置」的
        // DynamicsProcessing 挂在会话上，直接产生电流/失真噪声。
        applyTreble();
    }

    @ReactMethod
    public void setTrebleDb(int millibel) {
        trebleMb = millibel;
        if (trebleEnabled) applyTreble();
    }

    private void applyTreble() {
        if (trebleDp == null || trebleChannelCount <= 0) return;
        try {
            float gainDb = trebleMb / 100.0f; // trebleMb 单位为毫贝，换算为 dB
            if (gainDb > TREBLE_MAX_DB) gainDb = TREBLE_MAX_DB;
            if (gainDb < -TREBLE_MAX_DB) gainDb = -TREBLE_MAX_DB;
            // 未启用 或 增益≈0：直接关闭 DP，不做任何处理。
            // 空跑一个增益为 0 的 DynamicsProcessing 在部分设备上仍会引入电流底噪，
            // 且关闭后完全不影响音质，是最安全的旁路方式。
            if (!trebleEnabled || Math.abs(gainDb) < 0.01f) {
                trebleDp.setEnabled(false);
                Log.d(TAG, "applyTreble: 高音未启用或增益≈0，已关闭 DP（gainDb=" + gainDb
                    + " enabled=" + trebleEnabled + "），绑定会话=" + boundSession);
                return;
            }

            // postEq 采用多段平滑搁架（EqBand 的 cutoffFrequency 是「该频段处理的最高频率」topmost，不是中心频率）：
            // 每段增益 = 用户增益 × 该段权重，权重沿对数频率轴做升余弦过渡，
            // 使相邻频段增益差 ≤ 约 2dB，避免频域硬跳变导致的 FFT 时域混叠（电流声）。
            // 注意 EqBand 的 enabled 传 false 会使该频段**静音**（而非旁路），因此所有频段都必须为 true，
            // 不需要提升的频段用 gain=0 表示直通。
            DynamicsProcessing.Eq eq = new DynamicsProcessing.Eq(true, true, TREBLE_BAND_COUNT);
            StringBuilder curveLog = new StringBuilder();
            for (int b = 0; b < TREBLE_BAND_COUNT; b++) {
                float w = trebleBandWeight(b);
                float bandGain = gainDb * w;
                eq.setBand(b, new DynamicsProcessing.EqBand(true, TREBLE_BAND_CUTOFF_HZ[b], bandGain));
                curveLog.append("[").append(b).append("] <=")
                        .append(TREBLE_BAND_CUTOFF_HZ[b]).append("Hz w=")
                        .append(String.format("%.4f", w)).append(" gain=")
                        .append(String.format("%.3f", bandGain)).append("dB  ");
            }
            // 整条曲线一次性原子下发到所有声道：避免逐段 set 时出现「频段截止频率暂时非单调」的中间态
            // （引擎按 binNext = 上段 binStop + 1 累加，非单调会导致部分频段被跳过、增益残留）。
            trebleDp.setPostEqAllChannelsTo(eq);
            trebleDp.setEnabled(true);
            // 诊断（下发曲线 + 回读校验）统一延迟到停止调节后执行，避免拖动过程中刷屏与 binder 风暴。
            scheduleTrebleDiagnostics(gainDb, curveLog.toString());
        } catch (Exception e) {
            Log.e(TAG, "applyTreble 失败，为避免未配置的效果产生噪声，强制关闭 trebleDp", e);
            try { trebleDp.setEnabled(false); } catch (Exception ignored) {}
        }
    }

    /**
     * 安排一次「停手后」的高音完整诊断输出。
     *
     * ⚠️ 诊断内容一条都没删，只是改变了输出时机：
     *   原实现在 applyTreble() 里同步做 声道数 × 频段数 次 getPostEqBandByChannelIndex()
     *   跨进程读取并打印同样多的 logcat 行。用户拖动滑块每秒触发几十次 applyTreble()，
     *   等于每秒上千次 binder 调用 + 上千行日志，直接把 UI 线程与 logcat 打满
     *   （表现为滑块渲染延迟数秒、松手后位置回跳）。
     *   现在改为：每次调节都撤销上一个待执行任务并重排，拖动过程中一次都不执行；
     *   停手 TREBLE_DIAG_DELAY_MS 后统一输出一次「最终生效状态」的完整回读，
     *   信息量不减，反而比刷屏几百行更容易读。
     */
    private void scheduleTrebleDiagnostics(final float gainDb, final String curveLog) {
        if (trebleDiagTask != null) diagHandler.removeCallbacks(trebleDiagTask);
        trebleDiagTask = new Runnable() {
            @Override
            public void run() {
                trebleDiagTask = null;
                DynamicsProcessing dp = trebleDp;
                if (dp == null) return;
                try {
                    Log.d(TAG, "applyTreble 下发曲线(" + TREBLE_BAND_COUNT + "段): " + curveLog);
                    for (int ch = 0; ch < trebleChannelCount; ch++) {
                        for (int b = 0; b < TREBLE_BAND_COUNT; b++) {
                            Log.d(TAG, "applyTreble 回读 ch=" + ch + " band=" + b
                                + " " + dp.getPostEqBandByChannelIndex(ch, b).toString());
                        }
                    }
                    Log.d(TAG, "音效状态 Treble(DP postEq 多段平滑搁架): enabled=" + dp.getEnabled()
                        + " gainDb=" + gainDb
                        + " 过渡区=" + TREBLE_RAMP_START_HZ + "Hz~" + TREBLE_RAMP_END_HZ + "Hz"
                        + " 频段数=" + TREBLE_BAND_COUNT
                        + " 声道数=" + trebleChannelCount + " 绑定会话=" + boundSession);
                } catch (Exception e) {
                    Log.e(TAG, "applyTreble 回读失败", e);
                }
            }
        };
        diagHandler.postDelayed(trebleDiagTask, TREBLE_DIAG_DELAY_MS);
    }

    /**
     * 创建高音 effect：DynamicsProcessing 的 postEq 高频提升（多段平滑搁架）。
     * 类型不同于 Equalizer，可与图形 EQ 同会话共存。
     *
     * 构造参数顺序（已对照 AOSP 源码核实，务必勿改）：
     *   Builder(int variant, int channelCount,
     *           boolean preEqInUse,  int preEqBandCount,
     *           boolean mbcInUse,    int mbcBandCount,
     *           boolean postEqInUse, int postEqBandCount,
     *           boolean limiterInUse)
     *
     * 此处只启用 postEq 与 limiter：
     *   - variant 用 0（FAVOR_FREQUENCY_RESOLUTION）：FFT 块更长、频率分辨率更高，
     *     频段边界的时域混叠更弱，正是高音搁架需要的取向。
     *   - mbc 必须关闭。若误开多频段压缩器又不配置其参数，压缩器会以默认包络参数持续工作，
     *     直接导致「一打开高音就有电流声」的失真。
     *   - postEq 频段数必须等于 TREBLE_BAND_COUNT（多段平滑搁架，防频域硬跳变，详见该常量注释）。
     *   - limiter 必须开启（防数字削波），但要用温和参数：默认 threshold=-2dB / ratio=10:1 /
     *     attack=1ms 的强压缩在高音 boost 后信号频繁过阈时会做快速增益调制，
     *     产生可闻的高频「电流/吱吱」失真；改为 -1dB / 2:1 / attack 5ms / release 200ms，
     *     只在真正逼近满幅时轻微限幅，不再主动制造噪声。
     */
    private DynamicsProcessing createTrebleDp(int target) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null;
        // 优先按立体声创建；个别设备会话为单声道时回退为 1 声道，避免下发频段时声道越界。
        int[] tryChannels = { 2, 1 };
        for (int ch : tryChannels) {
            try {
                DynamicsProcessing.Config cfg = new DynamicsProcessing.Config.Builder(
                    0,      // variant
                    ch,     // channelCount
                    false, 0,   // preEq 不启用
                    false, 0,   // mbc 不启用（关键：启用但不配置会产生电流噪声）
                    true, TREBLE_BAND_COUNT,   // postEq 启用，多段平滑搁架（防频域硬跳变产生的时域混叠）
                    true        // limiter 启用，防止增益后削波
                ).setLimiterAllChannelsTo(new DynamicsProcessing.Limiter(
                    true,    // inUse
                    true,    // enabled
                    0,       // linkGroup
                    5.0f,    // attackTime (ms)：默认 1ms 过快的增益调制会产生高频电流/吱吱失真
                    200.0f,  // releaseTime (ms)：默认 60ms 过短，泵浦更明显
                    2.0f,    // ratio (N:1)：默认 10:1 强压缩，改 2:1 温和限幅仅防削波
                    -1.0f,   // threshold (dBFS)：默认 -2dB 过于敏感，经常触发
                    0.0f     // postGain (dB)
                )).build();
                DynamicsProcessing dp = new DynamicsProcessing(0, target, cfg);
                trebleChannelCount = ch;
                // ===== 诊断：回读实际生效的 Config，确认 build 没有静默丢弃 stage / 频段 / limiter 参数 =====
                try {
                    DynamicsProcessing.Config readback = dp.getConfig();
                    Log.d(TAG, "createTrebleDp 回读 Config: variant=" + readback.getVariant()
                        + " preEqInUse=" + readback.isPreEqInUse()
                        + " mbcInUse=" + readback.isMbcInUse()
                        + " postEqInUse=" + readback.isPostEqInUse()
                        + " postEqBandCount=" + readback.getPostEqBandCount()
                        + " limiterInUse=" + readback.isLimiterInUse());
                    for (int c = 0; c < ch; c++) {
                        DynamicsProcessing.Eq eq = readback.getPostEqByChannelIndex(c);
                        for (int b = 0; b < readback.getPostEqBandCount(); b++) {
                            Log.d(TAG, "  回读 postEq ch=" + c + " band=" + b + " " + eq.getBand(b).toString());
                        }
                        if (readback.isLimiterInUse()) {
                            Log.d(TAG, "  回读 limiter ch=" + c + " " + readback.getLimiterByChannelIndex(c).toString());
                        }
                    }
                } catch (Exception e) { Log.e(TAG, "createTrebleDp 回读失败", e); }
                Log.d(TAG, "createTrebleDp: 创建成功 声道数=" + ch + " 会话=" + target);
                return dp;
            } catch (Exception e) {
                Log.e(TAG, "createTrebleDp: 以 " + ch + " 声道创建失败", e);
            }
        }
        trebleChannelCount = 0;
        return null;
    }

    // ===================== 播放器会话自动重试 =====================

    /** 保活静音轨道会话（未播放时用于占位会话，使 AudioEffect 始终可创建） */
    private int resolveKeepAliveSession() {
        ensureKeepAlive();
        return keepAliveSession;
    }

    /**
     * 播放器会话暂不可挂（音频未激活，典型 Error -3）时，安排自动重试：
     * 一旦音频开始出声，原生会在延迟后重新尝试把效果挂回播放器会话，无需用户重启 App。
     */
    private void schedulePlayerRetry() {
        if (sessionId <= 0) return;
        if (retryCount >= MAX_RETRIES) {
            Log.d(TAG, "schedulePlayerRetry: 已达最大重试次数(" + MAX_RETRIES + ")，停止自动重挂播放器会话（保持保活）");
            return;
        }
        if (retryRunnable != null) retryHandler.removeCallbacks(retryRunnable);
        retryRunnable = new Runnable() {
            @Override
            public void run() {
                retryRunnable = null;
                // ⚠️ Handler 跑在主线程，而各 @ReactMethod 跑在 RN 原生模块队列线程。
                // 效果实例字段若被两个线程同时读写，可能「一边 release、一边正在用」而崩溃。
                // 故这里只用 Handler 计时，真正的重挂工作 post 回原生模块线程，保持单线程串行。
                getReactApplicationContext().runOnNativeModulesQueueThread(new Runnable() {
                    @Override
                    public void run() {
                        if (sessionId <= 0) return;
                        retryCount++;
                        Log.d(TAG, "retryPlayerSession: 第 " + retryCount + " 次尝试挂接播放器会话 " + sessionId);
                        playerSessionUnavailable = false; // 允许重新尝试播放器会话
                        try { ensureEffects(); } catch (Throwable t) { Log.e(TAG, "retryPlayerSession 失败", t); }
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

    // ===================== 工具 =====================

    private static int clamp(int v, int lo, int hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    @ReactMethod
    public void release() {
        cancelRetry();
        releaseSessionEffects();
        if (keepAliveTrack != null) {
            try { keepAliveTrack.release(); } catch (Exception ignored) {}
            keepAliveTrack = null;
            keepAliveSession = 0;
        }
    }
}
