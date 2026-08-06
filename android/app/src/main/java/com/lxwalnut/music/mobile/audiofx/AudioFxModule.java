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
    private DynamicsProcessing trebleDp;  // 高音：DynamicsProcessing 的 postEq 单频段（类型不同于 Equalizer，可与图形 EQ 同会话共存）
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

    // ===================== 高音（DynamicsProcessing 的 postEq 单频段，类型不同于 Equalizer，可与图形 EQ 同会话共存）=====================

    @ReactMethod
    public void setTrebleEnabled(boolean enabled) {
        trebleEnabled = enabled;
        ensureEffects();
        if (trebleDp != null) {
            try {
                trebleDp.setEnabled(enabled);
                if (enabled) applyTreble();
            } catch (Exception e) { Log.e(TAG, "setTrebleEnabled 失败", e); }
        }
    }

    @ReactMethod
    public void setTrebleDb(int millibel) {
        trebleMb = millibel;
        if (trebleEnabled) applyTreble();
    }

    private void applyTreble() {
        if (trebleDp == null) return;
        try {
            // EqBand(boolean inUse, float cutoffFrequencyHz, float gainDb)
            float gainDb = trebleMb / 100.0f; // trebleMb 单位为 millibel，转换为 dB
            DynamicsProcessing.EqBand bandL = new DynamicsProcessing.EqBand(true, 10000.0f, gainDb);
            DynamicsProcessing.EqBand bandR = new DynamicsProcessing.EqBand(true, 10000.0f, gainDb);
            // 立体声（channelCount=2）：左右声道都设置 postEq 频段，否则只有单侧声道被处理
            trebleDp.setPostEqBandByChannelIndex(0, 0, bandL);
            trebleDp.setPostEqBandByChannelIndex(1, 0, bandR);
            trebleDp.setEnabled(trebleEnabled);
            Log.d(TAG, "音效状态 Treble(DP postEq): enabled=" + trebleDp.getEnabled()
                + " targetGainDb=" + gainDb + " 双声道已下发" + " 绑定会话=" + boundSession);
        } catch (Exception e) { Log.e(TAG, "applyTreble 失败", e); }
    }

    /** 创建高音 effect：DynamicsProcessing 的 postEq 单频段（高频增益）。类型不同于 Equalizer，可与图形 EQ 同会话共存。 */
    private DynamicsProcessing createTrebleDp(int target) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null;
        try {
            // 9 参数：variant, channelCount, preEqInUse, preEqBandCount, postEqInUse, postEqBandCount, preMbcInUse, preMbcBandCount, postMbcInUse
            // channelCount 必须为 2（立体声），与播放会话声道数一致。
            // 若写成 1（单声道），挂在立体声会话上会导致声道映射错乱，即使增益为 0 也会产生嗡嗡/电流类失真噪声。
            DynamicsProcessing.Config.Builder cfgBuilder = new DynamicsProcessing.Config.Builder(
                0, 2, false, 0, true, 1, false, 0, false);
            return new DynamicsProcessing(0, target, cfgBuilder.build());
        } catch (Exception e) {
            Log.e(TAG, "createTrebleDp 失败", e);
            return null;
        }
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
