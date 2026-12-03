package com.lxwalnut.music.mobile.audiofx;

import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.audiofx.AudioEffect;
import android.media.audiofx.BassBoost;
import android.media.audiofx.DynamicsProcessing;
import android.media.audiofx.LoudnessEnhancer;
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

public class AudioFxModule extends ReactContextBaseJavaModule {

    private static final String TAG = "AudioFxModule";

    private int sessionId = 0;
    private android.media.audiofx.Visualizer foliaSpectrum;
    private int foliaSpectrumGeneration;

    @ReactMethod
    public synchronized void startFoliaSpectrum(int playerSession, Promise promise) {
        if (playerSession <= 0) {
            promise.resolve(0);
            return;
        }
        releaseFoliaSpectrum();
        try {
            foliaSpectrum = new android.media.audiofx.Visualizer(playerSession);
            int[] size = android.media.audiofx.Visualizer.getCaptureSizeRange();
            int captureSize = Math.max(size[0], Math.min(512, size[1]));
            if (foliaSpectrum.setCaptureSize(captureSize) != 0 || foliaSpectrum.setEnabled(true) != 0) {
                releaseFoliaSpectrum();
                promise.resolve(0);
                return;
            }
            promise.resolve(++foliaSpectrumGeneration);
        } catch (RuntimeException e) {
            releaseFoliaSpectrum();
            promise.resolve(0);
        }
    }

    @ReactMethod
    public synchronized void stopFoliaSpectrum(int generation) {
        if (generation == foliaSpectrumGeneration) releaseFoliaSpectrum();
    }

    @ReactMethod
    public synchronized void readFoliaSpectrum(int generation, Promise promise) {
        if (foliaSpectrum == null || generation != foliaSpectrumGeneration) {
            promise.resolve(null);
            return;
        }
        try {
            byte[] fft = new byte[foliaSpectrum.getCaptureSize()];
            if (foliaSpectrum.getFft(fft) != 0) {
                promise.resolve(null);
                return;
            }
            double hzPerBin = foliaSpectrum.getSamplingRate() / (1000.0 * fft.length);
            double[] boundaries = {250, 500, 2000, 4000, 16000};
            String[] names = {"bass", "lowMid", "mid", "vocal", "treble"};
            double[] peaks = new double[names.length];
            int band = 0;
            for (int i = 2; i < fft.length; i += 2) {
                double frequency = i / 2 * hzPerBin;
                while (band < boundaries.length && frequency >= boundaries[band]) band++;
                if (band == boundaries.length) break;
                double magnitude = Math.hypot(fft[i], fft[i + 1]);
                peaks[band] = Math.max(peaks[band], Math.min(1, magnitude / 128));
            }
            WritableMap result = Arguments.createMap();
            double power = 0;
            for (int i = 0; i < names.length; i++) {
                result.putDouble(names[i], peaks[i]);
                power += peaks[i];
            }
            result.putDouble("power", power / names.length);
            promise.resolve(result);
        } catch (RuntimeException e) {
            promise.resolve(null);
        }
    }

    private void releaseFoliaSpectrum() {
        if (foliaSpectrum != null) {
            foliaSpectrum.release();
            foliaSpectrum = null;
        }
    }

    @Override
    public synchronized void invalidate() {
        releaseFoliaSpectrum();
        super.invalidate();
    }

    private AudioTrack keepAliveTrack;
    private int keepAliveSession = 0;

    private int boundSession = -1;

    private BassBoost bassBoost;
    private Virtualizer virtualizer;
    private LoudnessEnhancer loudnessEnhancer;
    private PresetReverb presetReverb;
    private DynamicsProcessing trebleDp;

    private boolean bassEnabled = false;
    private int bassStrength = 0;                 // 0~1000
    private boolean virtualizerEnabled = false;
    private int virtualizerStrength = 0;          // 0~1000
    private boolean loudnessEnabled = false;
    private int loudnessGain = 0;                 // millibel
    private boolean reverbEnabled = false;
    private int reverbPreset = 0;                 // PresetReverb.PRESET_*
    private boolean trebleEnabled = false;
    private int trebleMb = 0;
    private int trebleChannelCount = 0;

    private boolean playerSessionUnavailable = false;

    private final Handler retryHandler = new Handler(Looper.getMainLooper());
    private Runnable retryRunnable = null;
    private static final long RETRY_DELAY_MS = 400L;
    private static final int MAX_RETRIES = 15;
    private int retryCount = 0;

    private final Handler diagHandler = new Handler(Looper.getMainLooper());
    private Runnable trebleDiagTask;
    private static final long TREBLE_DIAG_DELAY_MS = 400L;

    private static final float[] TREBLE_BAND_CUTOFF_HZ = {
        2000.0f, 2600.0f, 3300.0f, 4200.0f, 5300.0f, 6700.0f,
        8400.0f, 10600.0f, 13400.0f, 16000.0f, 19000.0f, 24000.0f
    };
    private static final int TREBLE_BAND_COUNT = TREBLE_BAND_CUTOFF_HZ.length;
    private static final float TREBLE_RAMP_START_HZ = 2000.0f;
    private static final float TREBLE_RAMP_END_HZ = 16000.0f;
    private static final float TREBLE_MAX_DB = 12.0f;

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

    private void ensureEffects() {
        if (sessionId > 0 && !playerSessionUnavailable) {
            try {
                ensureEffectsOn(sessionId);
                return;
            } catch (Exception e) {
                Log.w(TAG, "ensureEffects: 播放器会话 " + sessionId + " 暂不可用（音频未激活），回退保活轨道并重试", e);
                Log.w(TAG, "[AudioFx-校验] 结论=【无效-未绑定播放流】 播放器会话=" + sessionId
                    + " 实例创建失败，回退保活占位轨道，无实际音频效果（等待自动重试）");
                playerSessionUnavailable = true;
                schedulePlayerRetry();
            }
        }
        try {
            ensureEffectsOn(resolveKeepAliveSession());
        } catch (Exception e) {
            Log.e(TAG, "ensureEffects: 保活轨道会话上创建音效也失败", e);
            Log.e(TAG, "[AudioFx-校验] 结论=【无效-音效实例创建失败】 保活会话与播放器会话均创建失败");
        }
    }

    private void ensureEffectsOn(int target) throws Exception {
        if (target <= 0) {
            IllegalStateException ex = new IllegalStateException("无法创建音效：无有效音频会话且保活轨道创建失败");
            Log.e(TAG, "ensureEffectsOn: " + ex.getMessage());
            return;
        }
        boolean rebuilt = false;
        if (boundSession != target) {
            releaseSessionEffects();
            rebuilt = true;
        }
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
        if (trebleEnabled && trebleDp == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try { trebleDp = createTrebleDp(target); rebuilt = true; }
            catch (Exception e) { Log.e(TAG, "ensureEffects: 创建 trebleDp 失败", e); throw e; }
        } else if (!trebleEnabled && trebleDp != null) {
            safeRelease(trebleDp); trebleDp = null; trebleChannelCount = 0; rebuilt = true;
        }
        boundSession = target;
        if (!rebuilt) return;
        Log.d(TAG, "ensureEffects: 目标会话=" + target
            + " | 实例 BassBoost=" + (bassBoost != null)
            + " Virtualizer=" + (virtualizer != null)
            + " Loudness=" + (loudnessEnhancer != null)
            + " Reverb=" + (presetReverb != null)
            + " TrebleDP=" + (trebleDp != null));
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

    @ReactMethod
    public void setTrebleEnabled(boolean enabled) {
        trebleEnabled = enabled;
        Log.d(TAG, "setTrebleEnabled 入口: enabled=" + enabled
            + " trebleDp=" + (trebleDp == null ? "null" : "exist")
            + " trebleChannelCount=" + trebleChannelCount
            + " boundSession=" + boundSession
            + " sdk=" + Build.VERSION.SDK_INT);
        ensureEffects();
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
            float gainDb = trebleMb / 100.0f;
            if (gainDb > TREBLE_MAX_DB) gainDb = TREBLE_MAX_DB;
            if (gainDb < -TREBLE_MAX_DB) gainDb = -TREBLE_MAX_DB;
            if (!trebleEnabled || Math.abs(gainDb) < 0.01f) {
                trebleDp.setEnabled(false);
                Log.d(TAG, "applyTreble: 高音未启用或增益≈0，已关闭 DP（gainDb=" + gainDb
                    + " enabled=" + trebleEnabled + "），绑定会话=" + boundSession);
                return;
            }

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
            trebleDp.setPostEqAllChannelsTo(eq);
            trebleDp.setEnabled(true);
            scheduleTrebleDiagnostics(gainDb, curveLog.toString());
        } catch (Exception e) {
            Log.e(TAG, "applyTreble 失败，为避免未配置的效果产生噪声，强制关闭 trebleDp", e);
            try { trebleDp.setEnabled(false); } catch (Exception ignored) {}
        }
    }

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

    private DynamicsProcessing createTrebleDp(int target) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null;
        int[] tryChannels = { 2, 1 };
        for (int ch : tryChannels) {
            try {
                DynamicsProcessing.Config cfg = new DynamicsProcessing.Config.Builder(
                    0,      // variant
                    ch,     // channelCount
                    false, 0,
                    false, 0,
                    true, TREBLE_BAND_COUNT,
                    true
                ).setLimiterAllChannelsTo(new DynamicsProcessing.Limiter(
                    true,    // inUse
                    true,    // enabled
                    0,       // linkGroup
                    5.0f,
                    200.0f,
                    2.0f,
                    -1.0f,
                    0.0f     // postGain (dB)
                )).build();
                DynamicsProcessing dp = new DynamicsProcessing(0, target, cfg);
                trebleChannelCount = ch;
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

    private int resolveKeepAliveSession() {
        ensureKeepAlive();
        return keepAliveSession;
    }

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
                getReactApplicationContext().runOnNativeModulesQueueThread(new Runnable() {
                    @Override
                    public void run() {
                        if (sessionId <= 0) return;
                        retryCount++;
                        Log.d(TAG, "retryPlayerSession: 第 " + retryCount + " 次尝试挂接播放器会话 " + sessionId);
                        playerSessionUnavailable = false;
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
