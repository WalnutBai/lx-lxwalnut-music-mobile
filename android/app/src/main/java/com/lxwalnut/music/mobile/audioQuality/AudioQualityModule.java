package com.lxwalnut.music.mobile.audioQuality;

import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

public class AudioQualityModule extends ReactContextBaseJavaModule {

  public AudioQualityModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "AudioQualityModule";
  }

  private void setDataSource(MediaExtractor extractor, String filePath) throws Exception {
    if (filePath.startsWith("content://") || filePath.startsWith("file://")) {
      extractor.setDataSource(getReactApplicationContext(), Uri.parse(filePath), null);
      return;
    }
    extractor.setDataSource(filePath);
  }

  @ReactMethod
  public void readAudioQuality(String filePath, Promise promise) {
    WritableMap result = Arguments.createMap();
    MediaExtractor extractor = new MediaExtractor();
    try {
      setDataSource(extractor, filePath);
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
