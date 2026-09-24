package com.guichaguri.trackplayer.service;

import static androidx.media3.common.C.WAKE_MODE_NONE;
import static androidx.media3.exoplayer.DefaultLoadControl.DEFAULT_BACK_BUFFER_DURATION_MS;
import static androidx.media3.exoplayer.DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_MS;
import static androidx.media3.exoplayer.DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_MS;
import static androidx.media3.exoplayer.DefaultLoadControl.DEFAULT_MAX_BUFFER_MS;
import static androidx.media3.exoplayer.DefaultLoadControl.DEFAULT_MIN_BUFFER_MS;

import android.annotation.SuppressLint;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioManager;
import android.net.wifi.WifiManager;
import android.net.wifi.WifiManager.WifiLock;
import android.os.Bundle;
import android.os.Handler;
import android.os.PowerManager;
import android.os.PowerManager.WakeLock;
import android.util.Log;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.LoadControl;
import androidx.media3.exoplayer.Renderer;
import androidx.media3.exoplayer.audio.AudioRendererEventListener;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer;
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo;
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;
import androidx.media3.decoder.ffmpeg.FfmpegAudioRenderer;

import java.util.ArrayList;

import com.guichaguri.trackplayer.module.MusicEvents;
import com.guichaguri.trackplayer.service.metadata.MetadataManager;
import com.guichaguri.trackplayer.service.models.Track;
import com.guichaguri.trackplayer.service.player.ExoPlayback;
import com.guichaguri.trackplayer.service.player.LocalPlayback;

/**
 * @author Guichaguri
 */
@UnstableApi
public class MusicManager {

    private final MusicService service;

    private final WakeLock wakeLock;
    private WifiLock wifiLock = null;

    private final MetadataManager metadata;
    private ExoPlayback playback;

    // @RequiresApi(26)
    // private AudioFocusRequest focus = null;
    // private boolean hasAudioFocus = false;
    // private boolean wasDucking = false;

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            service.emit(MusicEvents.BUTTON_PAUSE, null);
        }
    };
    private boolean receivingNoisyEvents = false;

    private boolean stopWithApp = false;
    // private boolean alwaysPauseOnInterruption = false;
    private String playState = null;
    private boolean shouldHandleAudioFocus = true;

    @SuppressLint("InvalidWakeLockTag")
    public MusicManager(MusicService service) {
        this.service = service;
        this.metadata = new MetadataManager(service, this);

        PowerManager powerManager = (PowerManager)service.getSystemService(Context.POWER_SERVICE);
        wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "track-player-wake-lock");
        wakeLock.setReferenceCounted(false);

        // Android 7: Use the application context here to prevent any memory leaks
        WifiManager wifiManager = (WifiManager)service.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifiManager != null) {
            wifiLock = wifiManager.createWifiLock(WifiManager.WIFI_MODE_FULL, "track-player-wifi-lock");
            wifiLock.setReferenceCounted(false);
        }
    }

    public ExoPlayback getPlayback() {
        return playback;
    }

    public boolean shouldStopWithApp() {
        return stopWithApp;
    }

    public void setStopWithApp(boolean stopWithApp) {
        this.stopWithApp = stopWithApp;
    }

    // public void setAlwaysPauseOnInterruption(boolean alwaysPauseOnInterruption) {
    //     this.alwaysPauseOnInterruption = alwaysPauseOnInterruption;
    // }

    public MetadataManager getMetadata() {
        return metadata;
    }

    public Handler getHandler() {
        return service.handler;
    }

    public void switchPlayback(ExoPlayback playback) {
        if(this.playback != null) {
            this.playback.stop();
            this.playback.destroy();
        }

        this.playback = playback;

        if(this.playback != null) {
            this.playback.initialize();
        }
    }

    public LocalPlayback createLocalPlayback(Bundle options) {
        boolean autoUpdateMetadata = options.getBoolean("autoUpdateMetadata", true);
        boolean shouldHandleAudioFocus = options.getBoolean("handleAudioFocus", true);
        this.shouldHandleAudioFocus = shouldHandleAudioFocus;
        boolean shouldEnableAudioOffload = options.getBoolean("audioOffload", true);
        int minBuffer = (int)Utils.toMillis(options.getDouble("minBuffer", Utils.toSeconds(DEFAULT_MIN_BUFFER_MS)));
        int maxBuffer = (int)Utils.toMillis(options.getDouble("maxBuffer", Utils.toSeconds(DEFAULT_MAX_BUFFER_MS)));
        int playBuffer = (int)Utils.toMillis(options.getDouble("playBuffer", Utils.toSeconds(DEFAULT_BUFFER_FOR_PLAYBACK_MS)));
        int backBuffer = (int)Utils.toMillis(options.getDouble("backBuffer", Utils.toSeconds(DEFAULT_BACK_BUFFER_DURATION_MS)));
        long cacheMaxSize = (long)(options.getDouble("maxCacheSize", 0) * 1024);
        int multiplier = DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_MS / DEFAULT_BUFFER_FOR_PLAYBACK_MS;

        LoadControl control = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(minBuffer, maxBuffer, playBuffer, playBuffer * multiplier)
                .setBackBuffer(backBuffer, false)
                .build();

        // ⚠️ 修复「已拿到播放链接、却没有声音、进度条恒为 0」（网易云「母带」等 192kHz FLAC）：
        //
        // 192kHz 高采样率 FLAC 的单个音频帧可达 60KB+，而 c2.android.flac.decoder 的
        // max-input-size 只有 32KB（组件推荐值；media3 本身只请求 16KB）。media3 的
        // SampleDataQueue 按该上限分配 DecoderInputBuffer，于是每喂一帧就抛
        //   DecoderInputBuffer$InsufficientCapacityException: Buffer too small (32768 < 64310)
        // （实测同一首歌连抛 840 次、每 ~10ms 一次）。media3 对 InsufficientCapacityException
        // 的处理只是 onCodecError 记一条 "Audio codec error" 后重试，**不会扩容**，
        // 所以解码器永远拿不到数据 → AudioSink starvation（只有静音在写）→ renderer 一直
        // 停在 STATE_BUFFERING → 原生 position 恒为 0，而 Loader 会一路缓冲到 maxBuffer。
        // 表现就是：日志显示 URL 已拿到、bufferedPosition 在涨，但不出声、进度卡 0。
        //
        // 解法：把 FLAC 的 codecMaxInputSize 抬到 64KB。它会写进 MediaFormat 的
        // KEY_MAX_INPUT_SIZE，而 CCodec 取 max(客户端请求, 组件推荐 32KB)，因此能真正放大
        // 解码器的输入缓冲区。只对 audio/flac 生效，其它格式行为完全不变。
        //
        // ⚠️ 为什么必须是 64KB(65536) 而不是更大（2026-09-24 真机复测教训）：
        // 这台 HyperOS 设备的 /system/lib64/libstagefright.so（高通定制 MediaCodec.cpp，
        // 日志串 "memoryDecrease set audio max input size to %d"）在 configure 时会做钳制：
        //   - 普通应用的音频解码器，客户端 max-input-size > 0x10000(65536) 时强制改写为 16384
        //     （反汇编 MediaCodec::configure @0x1e2328：findInt32("max-input-size") 后
        //      `cmp w8, #0x10, lsl #12` + `b.le` 跳过 ⇒ ≤65536 原样放行，>65536 才钳到 16384；
        //      仅进程名为 *.cts 四个 CTS 测试进程豁免）；
        //   - 之后 CCodec 再取 max(16384, 组件推荐 32768) = 32768，缓冲没变大，照样每帧抛
        //     InsufficientCapacityException（复测实例：请求 524288 → 被钳 → 仍 32768 < 45631）。
        // 故取 65536：不被钳的最大值。但 2026-09-24 复测发现真母带 FLAC 单帧可超 64KB
        // （岁末码头声明 77516、蚍蜉实际帧 70811），MediaCodec 路线在本 ROM 上对真母带无解。
        //
        // 最终解法（2026-09-24）：引入 FFmpeg 软解渲染器（FfmpegAudioRenderer，来自
        // org.jellyfin.media3:media3-ffmpeg-decoder:1.8.0+1，media3 1.8.0 对齐版）。
        // 它走纯软件解码 + AudioSink 直写，完全绕开 MediaCodec 的输入缓冲钳制，
        // 192kHz 母带 FLAC 直接可播。必须插在 out 列表最前：MediaCodecAudioRenderer
        // 对超限 FLAC 是「死循环不报错」，永远轮不到 fallback，所以 ffmpeg 必须优先。
        // ffmpeg 不支持的格式其 supportsFormatInternal 返回 false，自动落到下面的
        // MediaCodecAudioRenderer，其它格式行为不变。
        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service) {
            @Override
            protected void buildAudioRenderers(
                    Context context,
                    int extensionRendererMode,
                    MediaCodecSelector mediaCodecSelector,
                    boolean enableDecoderFallback,
                    AudioSink audioSink,
                    Handler eventHandler,
                    AudioRendererEventListener eventListener,
                    ArrayList<Renderer> out) {
                // FFmpeg 软解放最前（含 FLAC/母带优先走它）；libffmpegJNI.so 缺失时
                // supportsFormatInternal 恒 false，等价于自动禁用，不抛异常。
                out.add(0, new FfmpegAudioRenderer(eventHandler, eventListener, audioSink));
                out.add(new MediaCodecAudioRenderer(context, mediaCodecSelector, enableDecoderFallback,
                        eventHandler, eventListener, audioSink) {
                    @Override
                    protected int getCodecMaxInputSize(MediaCodecInfo codecInfo, Format format, Format[] streamFormats) {
                        int size = super.getCodecMaxInputSize(codecInfo, format, streamFormats);
                        if (format != null && MimeTypes.AUDIO_FLAC.equals(format.sampleMimeType)) {
                            return Math.max(size, 64 * 1024);
                        }
                        return size;
                    }
                });
                // 运行时确认：打印音频渲染器最终顺序（logcat 过滤 MusicManager 可见）。
                // 预期输出 "audio renderer order: FfmpegAudioRenderer,MediaCodecAudioRenderer,"
                // —— 若看到该顺序且播放 flac 时无 c2.android.flac.decoder 的 configure
                // 日志，即证明软解链路已生效。
                StringBuilder rendererOrder = new StringBuilder();
                for (Renderer r : out) {
                    rendererOrder.append(r.getName()).append(',');
                }
                Log.i("MusicManager", "audio renderer order: " + rendererOrder);
            }
        };

        ExoPlayer player = new ExoPlayer.Builder(service, renderersFactory)
                .setLoadControl(control)
                .setWakeMode(WAKE_MODE_NONE)
                .build();

        // ⚠️ 显式固定音频会话 id（而非依赖 media3 后台异步预生成）：
        // 这样 getAudioSessionId() 在 setSessionId 被调用时已经稳定非零，
        // EQ / BassBoost / Virtualizer 等 AudioEffect 能立刻挂到播放器会话上，
        // 避免「打包后音效失效」的首启 session 竞态（之前 media3 在后台才生成 session，
        // release 版 JS 启动更快，常在 session==0 时就绑定而失败）。
        try {
            android.media.AudioManager am =
                (android.media.AudioManager) service.getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                player.setAudioSessionId(am.generateAudioSessionId());
            }
        } catch (Throwable ignored) {
            // 极少数 ROM 不允许显式设 session，沿用 media3 默认（自身仍会异步预生成）
        }

        TrackSelectionParameters trackSelectionParameters = player.getTrackSelectionParameters().buildUpon()
            .setAudioOffloadPreferences(new TrackSelectionParameters.AudioOffloadPreferences.Builder()
                .setAudioOffloadMode(
                    shouldEnableAudioOffload
                        ? TrackSelectionParameters.AudioOffloadPreferences.AUDIO_OFFLOAD_MODE_ENABLED
                        : TrackSelectionParameters.AudioOffloadPreferences.AUDIO_OFFLOAD_MODE_DISABLED)
                .setIsGaplessSupportRequired(true)
                .build())
            .build();
        player.setTrackSelectionParameters(trackSelectionParameters);
        // player.addAudioOffloadListener(new ExoPlayer.AudioOffloadListener() {
        //     @Override
        //     public void onSleepingForOffloadChanged(boolean isSleepingForOffload) {
        //         Log.d(Utils.LOG, "onSleepingForOffloadChanged: " + isSleepingForOffload);
        //     }

        //     @Override
        //     public void onOffloadedPlayback(boolean isOffloadedPlayback) {
        //         Log.d(Utils.LOG, "onOffloadedPlayback: " + isOffloadedPlayback);
        //     }
        // });

        // player.addAnalyticsListener(new EventLogger(null));

        player.setAudioAttributes(new androidx.media3.common.AudioAttributes.Builder()
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).setUsage(C.USAGE_MEDIA).build(), shouldHandleAudioFocus);

        return new LocalPlayback(service, this, player, cacheMaxSize, autoUpdateMetadata);
    }

    @SuppressLint("WakelockTimeout")
    public void onPlay() {
        Log.d(Utils.LOG, "onPlay");
        if(playback == null) return;

        Track track = playback.getCurrentTrack();
        if(track == null) return;

        if(!playback.isRemote()) {
            // requestFocus();

            if(!receivingNoisyEvents) {
                receivingNoisyEvents = true;
                service.registerReceiver(noisyReceiver, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
            }

            if(!wakeLock.isHeld()) wakeLock.acquire();

            if(wifiLock != null && !Utils.isLocal(track.uri)) {
                if(!wifiLock.isHeld()) wifiLock.acquire();
            }
        }

        if (playback.shouldAutoUpdateMetadata())
            metadata.setActive(true);
    }

    public void onPause() {
        Log.d(Utils.LOG, "onPause");

        // Unregisters the noisy receiver
        if(receivingNoisyEvents) {
            service.unregisterReceiver(noisyReceiver);
            receivingNoisyEvents = false;
        }

        // Release the wake and the wifi locks
        if(wakeLock.isHeld()) wakeLock.release();
        if(wifiLock != null && wifiLock.isHeld()) wifiLock.release();

        if (playback.shouldAutoUpdateMetadata())
            metadata.setActive(true);
    }

    public void onStop() {
        Log.d(Utils.LOG, "onStop");

        // Unregisters the noisy receiver
        if(receivingNoisyEvents) {
            service.unregisterReceiver(noisyReceiver);
            receivingNoisyEvents = false;
        }

        // Release the wake and the wifi locks
        if(wakeLock.isHeld()) wakeLock.release();
        if(wifiLock != null && wifiLock.isHeld()) wifiLock.release();

        // abandonFocus();

        if (playback.shouldAutoUpdateMetadata())
            metadata.setActive(false);
    }

    public void onStateChange(int state) {
        Log.d(Utils.LOG, "onStateChange");

        Bundle bundle = new Bundle();
        bundle.putInt("state", state);
        service.emit(MusicEvents.PLAYBACK_STATE, bundle);
        if (playback.shouldAutoUpdateMetadata()) handleUpdateMetadata();
    }

    private void handleUpdateMetadata() {
        int state = playback.getState();
        String playState = Utils.isPlaying(state) ? "playing" : "paused";

        if (playState.equals(this.playState) && !Utils.isPlayingState(state))  return;

        this.playState = playState;

        // if (playback.shouldAutoUpdateMetadata())
        metadata.updatePlayback(playback, Utils.isPlaying(state));
    }

    public void onTrackUpdate(Integer prevIndex, long prevPos, Integer nextIndex, Track next) {
        Log.d(Utils.LOG, "onTrackUpdate");

        if (prevIndex == null && next == null) return;

        if(next != null && playback.shouldAutoUpdateMetadata()) metadata.updateMetadata(playback, next, Utils.isPlaying(playback.getState()));

        Bundle bundle = new Bundle();
        if (prevIndex != null) bundle.putInt("track", prevIndex);
        bundle.putDouble("position", Utils.toSeconds(prevPos));
        if (nextIndex != null) bundle.putInt("nextTrack", nextIndex);
        service.emit(MusicEvents.PLAYBACK_TRACK_CHANGED, bundle);
    }

    public void onReset() {
        metadata.removeNotifications();
    }

    public void onEnd(Integer previousIndex, long prevPos) {
        Log.d(Utils.LOG, "onEnd");

        Bundle bundle = new Bundle();
        if (previousIndex != null) bundle.putInt("track", previousIndex);
        bundle.putDouble("position", Utils.toSeconds(prevPos));
        service.emit(MusicEvents.PLAYBACK_QUEUE_ENDED, bundle);
    }

    public void onMetadataReceived(String source, String title, String url, String artist, String album, String date, String genre) {
        Log.d(Utils.LOG, "onMetadataReceived: " + source);

        Bundle bundle = new Bundle();
        bundle.putString("source", source);
        bundle.putString("title", title);
        bundle.putString("url", url);
        bundle.putString("artist", artist);
        bundle.putString("album", album);
        bundle.putString("date", date);
        bundle.putString("genre", genre);
        service.emit(MusicEvents.PLAYBACK_METADATA, bundle);
    }

    public void onError(String code, String error) {
        Log.d(Utils.LOG, "onError");
        Log.e(Utils.LOG, "Playback error: " + code + " - " + error);

        Bundle bundle = new Bundle();
        bundle.putString("code", code);
        bundle.putString("message", error);
        service.emit(MusicEvents.PLAYBACK_ERROR, bundle);
    }

    public void onAudioFocusChange(boolean permanent, boolean paused, boolean ducking) {
        if (!shouldHandleAudioFocus) return;
        Bundle bundle = new Bundle();
        bundle.putBoolean("permanent", permanent);
        bundle.putBoolean("paused", paused);
        bundle.putBoolean("ducking", ducking);
        // Log.e(Utils.LOG, "permanent： " + permanent + "  paused: " + paused + "  ducking: " + ducking);
        service.emit(MusicEvents.BUTTON_DUCK, bundle);
    }

    /* @Override
    public void onAudioFocusChange(int focus) {
        Log.d(Utils.LOG, "onDuck");

        boolean permanent = false;
        boolean paused = false;
        boolean ducking = false;

        switch(focus) {
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                Log.d(Utils.LOG, "AUDIOFOCUS_LOSS_TRANSIENT");
            case AudioManager.AUDIOFOCUS_LOSS:
                Log.d(Utils.LOG, "AUDIOFOCUS_LOSS");
                permanent = true;
                abandonFocus();
                paused = true;
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                Log.d(Utils.LOG, "AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK");
                if (alwaysPauseOnInterruption)
                    paused = true;
                else
                    ducking = true;
                break;
            default:
                break;
        }

        if (ducking) {
            playback.setVolumeMultiplier(0.5F);
            wasDucking = true;
        } else if (wasDucking) {
            playback.setVolumeMultiplier(1.0F);
            wasDucking = false;
        }

        Bundle bundle = new Bundle();
        bundle.putBoolean("permanent", permanent);
        bundle.putBoolean("paused", paused);
        service.emit(MusicEvents.BUTTON_DUCK, bundle);
    }

    private void requestFocus() {
        if(hasAudioFocus) return;
        Log.d(Utils.LOG, "Requesting audio focus...");

        AudioManager manager = (AudioManager)service.getSystemService(Context.AUDIO_SERVICE);
        int r;

        if(manager == null) {
            r = AudioManager.AUDIOFOCUS_REQUEST_FAILED;
        } else if(Build.VERSION.SDK_INT >= 26) {
            focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setOnAudioFocusChangeListener(this)
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build())
                    .setWillPauseWhenDucked(alwaysPauseOnInterruption)
                    .build();

            r = manager.requestAudioFocus(focus);
        } else {
            //noinspection deprecation
            r = manager.requestAudioFocus(this, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        }

        hasAudioFocus = r == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonFocus() {
        if(!hasAudioFocus) return;
        Log.d(Utils.LOG, "Abandoning audio focus...");

        AudioManager manager = (AudioManager)service.getSystemService(Context.AUDIO_SERVICE);
        int r;

        if(manager == null) {
            r = AudioManager.AUDIOFOCUS_REQUEST_FAILED;
        } else if(Build.VERSION.SDK_INT >= 26) {
            r = manager.abandonAudioFocusRequest(focus);
        } else {
            //noinspection deprecation
            r = manager.abandonAudioFocus(this);
        }

        hasAudioFocus = r != AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }*/

    public void destroy() {
        Log.d(Utils.LOG, "Releasing service resources...");

        // Disable audio focus
        // abandonFocus();

        // Stop receiving audio becoming noisy events
        if(receivingNoisyEvents) {
            service.unregisterReceiver(noisyReceiver);
            receivingNoisyEvents = false;
        }

        // Release the playback resources
        if(playback != null) playback.destroy();

        // Release the metadata resources
        metadata.destroy();

        // Release the locks
        if(wakeLock.isHeld()) wakeLock.release();
        if(wifiLock != null && wifiLock.isHeld()) wifiLock.release();
    }

}
