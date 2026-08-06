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

    /** 高音分频点：低于此频率的频段增益恒为 0，高于此频率的频段施加用户增益 */
    private static final float TREBLE_SHELF_HZ = 4000.0f;
    /**
     * 高音峰值中心频率。⚠️ EqBand 是 peak（钟形）滤波器，不是真正的高频搁架！
     * 旧值 20000Hz 在 44.1k 采样率下已顶到 Nyquist(22050Hz) 边缘，
     * peak 滤波器在此频率做 boost 极易自激振荡 → 高频嘶嘶/电流声。
     * 改到 12kHz：既覆盖可听高频区，又远离 Nyquist，消除自激。
     */
    private static final float TREBLE_TOP_HZ = 12000.0f;
    /** 高音增益钳位范围（dB），与 JS 滑块 -1200~1200 毫贝一致 */
    private static final float TREBLE_MAX_DB = 12.0f;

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
        releaseSessionEffects();
    }

    private void releaseSessionEffects() {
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

    /** 确保目标会话上的各效果实例已创建，并下发已保存的启用/参数状态 */
    private void ensureEffects() {
        int target = resolveTargetSession();
        if (target <= 0) {
            IllegalStateException ex = new IllegalStateException("无法创建音效：无有效音频会话且保活轨道创建失败");
            Log.e(TAG, "ensureEffects: " + ex.getMessage());
            return;
        }
        if (boundSession != target) {
            releaseSessionEffects();
        }
        try {
            if (bassBoost == null) bassBoost = new BassBoost(0, target);
        } catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 BassBoost 失败", e); }
        try {
            if (virtualizer == null) virtualizer = new Virtualizer(0, target);
        } catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 Virtualizer 失败", e); }
        try {
            if (loudnessEnhancer == null) loudnessEnhancer = new LoudnessEnhancer(target);
        } catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 LoudnessEnhancer 失败", e); }
        try {
            if (presetReverb == null) presetReverb = new PresetReverb(0, target);
        } catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 PresetReverb 失败", e); }
        try {
            if (trebleDp == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) trebleDp = createTrebleDp(target);
        } catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 trebleDp 失败", e); }
        boundSession = target;
        Log.d(TAG, "ensureEffects: 目标会话=" + target
            + " | 实例 BassBoost=" + (bassBoost != null)
            + " Virtualizer=" + (virtualizer != null)
            + " Loudness=" + (loudnessEnhancer != null)
            + " Reverb=" + (presetReverb != null)
            + " TrebleDP=" + (trebleDp != null));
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

            // postEq 采用两段结构：
            //   频段 0：中心 4kHz，增益恒为 0（peak 增益 0dB = 直通，不影响中低频）；
            //   频段 1：中心 12kHz，施加用户设定的高音增益（避开 Nyquist 区，防自激）。
            // 注意 EqBand 的 enabled 传 false 会使该频段静音（而非旁路），因此两段都必须为 true。
            for (int ch = 0; ch < trebleChannelCount; ch++) {
                trebleDp.setPostEqBandByChannelIndex(ch, 0,
                    new DynamicsProcessing.EqBand(true, TREBLE_SHELF_HZ, 0.0f));
                trebleDp.setPostEqBandByChannelIndex(ch, 1,
                    new DynamicsProcessing.EqBand(true, TREBLE_TOP_HZ, gainDb));
            }
            trebleDp.setEnabled(true);
            // ===== 诊断：下发后回读，确认频段真的按设定落地（而非被框架忽略）=====
            try {
                for (int ch = 0; ch < trebleChannelCount; ch++) {
                    for (int b = 0; b < 2; b++) {
                        Log.d(TAG, "applyTreble 回读 ch=" + ch + " band=" + b
                            + " " + trebleDp.getPostEqBandByChannelIndex(ch, b).toString());
                    }
                }
            } catch (Exception e) { Log.e(TAG, "applyTreble 回读失败", e); }
            Log.d(TAG, "音效状态 Treble(DP postEq 12kHz peak): enabled=" + trebleDp.getEnabled()
                + " gainDb=" + gainDb + " 分频点=" + TREBLE_SHELF_HZ + "Hz"
                + " 声道数=" + trebleChannelCount + " 绑定会话=" + boundSession);
        } catch (Exception e) {
            Log.e(TAG, "applyTreble 失败，为避免未配置的效果产生噪声，强制关闭 trebleDp", e);
            try { trebleDp.setEnabled(false); } catch (Exception ignored) {}
        }
    }

    /**
     * 创建高音 effect：DynamicsProcessing 的 postEq 高频提升（两段 peak 近似高频搁架）。
     * 类型不同于 Equalizer，可与图形 EQ 同会话共存。
     *
     * 构造参数顺序（已对照 AOSP 源码核实，务必勿改）：
     *   Builder(int variant, int channelCount,
     *           boolean preEqInUse,  int preEqBandCount,
     *           boolean mbcInUse,    int mbcBandCount,
     *           boolean postEqInUse, int postEqBandCount,
     *           boolean limiterInUse)
     *
     * 此处只启用 postEq（2 段）与 limiter：
     *   - mbc 必须关闭。若误开多频段压缩器又不配置其参数，压缩器会以默认包络参数持续工作，
     *     直接导致「一打开高音就有电流声」的失真。
     *   - limiter 必须开启，用于在提升高频增益后限幅，防止数字削波爆音。
     *   - 峰值频率用 12kHz 而非 20kHz：EqBand 是 peak 滤波器，20kHz 接近 Nyquist 会自激（详见 applyTreble）。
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
                    true, 2,    // postEq 启用，2 个频段（低频段占位 + 高频搁架）
                    true        // limiter 启用，防止增益后削波
                ).build();
                DynamicsProcessing dp = new DynamicsProcessing(0, target, cfg);
                trebleChannelCount = ch;
                // ===== 诊断：回读实际生效的 Config，确认 build 没有静默丢弃 stage / 频段 =====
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

    // ===================== 工具 =====================

    private static int clamp(int v, int lo, int hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    @ReactMethod
    public void release() {
        releaseSessionEffects();
        if (keepAliveTrack != null) {
            try { keepAliveTrack.release(); } catch (Exception ignored) {}
            keepAliveTrack = null;
            keepAliveSession = 0;
        }
    }
}
