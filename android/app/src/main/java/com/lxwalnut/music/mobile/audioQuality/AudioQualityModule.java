package com.lxwalnut.music.mobile.audioQuality;

import android.media.MediaExtractor;
import android.media.MediaFormat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

/**
 * 本地音频「真实音质」参数读取。
 * 复刻 Halcyon（AudioTagRepository.readQualityInfoBlocking）：用 android.media.MediaExtractor
 * 解析音频轨 MediaFormat，提取 mime / 比特率 / 采样率 / 位深(bits-per-sample) / 声道数。
 * 与 Halcyon 一样，部分封装格式（如 FLAC 的位深、CBR 比特率）MediaFormat 可能不提供，
 * 由 JS 层按采样率/比特率启发式补全（normalizedBitDepth）。
 * 支持绝对路径与 content:// URI。
 */
public class AudioQualityModule extends ReactContextBaseJavaModule {

  public AudioQualityModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "AudioQualityModule";
  }

  /**
   * 读取本地音频文件真实音质参数。
   * resolve 返回 { mime, bitRate, sampleRate, bitDepth, channels }，
   * 读取失败时 resolve 空 map（不 reject，扫描不因单文件失败中断）。
   */
  @ReactMethod
  public void readAudioQuality(String filePath, Promise promise) {
    WritableMap result = Arguments.createMap();
    MediaExtractor extractor = new MediaExtractor();
    try {
      extractor.setDataSource(filePath);
      MediaFormat audioFormat = null;
      for (int i = 0; i < extractor.getTrackCount(); i++) {
        MediaFormat format = extractor.getTrackFormat(i);
        String mime = format.getString(MediaFormat.KEY_MIME);
        if (mime != null && mime.startsWith("audio/")) {
          audioFormat = format;
          break;
        }
      }
      if (audioFormat != null) {
        result.putString("mime", getString(audioFormat, MediaFormat.KEY_MIME, ""));
        result.putDouble("bitRate", getInt(audioFormat, MediaFormat.KEY_BIT_RATE));
        result.putDouble("sampleRate", getInt(audioFormat, MediaFormat.KEY_SAMPLE_RATE));
        // MediaFormat 非公开键：位深。部分格式（FLAC/MP4-ALAC）会暴露，缺失时 JS 层启发式补全
        result.putDouble("bitDepth", getInt(audioFormat, "bits-per-sample"));
        result.putDouble("channels", getInt(audioFormat, MediaFormat.KEY_CHANNEL_COUNT));
      }
      promise.resolve(result);
    } catch (Exception e) {
      promise.resolve(result);
    } finally {
      extractor.release();
    }
  }

  private static String getString(MediaFormat format, String key, String def) {
    try {
      String v = format.getString(key);
      return v != null ? v : def;
    } catch (Exception e) {
      return def;
    }
  }

  private static int getInt(MediaFormat format, String key) {
    try {
      if (format.containsKey(key)) return format.getInteger(key);
    } catch (Exception ignored) {
    }
    return 0;
  }
}
