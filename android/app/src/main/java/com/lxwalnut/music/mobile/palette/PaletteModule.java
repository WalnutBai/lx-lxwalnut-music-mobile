package com.lxwalnut.music.mobile.palette;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.util.Log;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 播放页封面主色提取原生模块（QQ 风格渐变背景的地基）。
 *
 * JS 层拿不到图片像素，这里是唯一缺口：把封面图一步降采样到 ~48px，
 * 在原生后台线程做颜色量化（RGB 4bit/通道直方图 + 饱和度/明度加权评分），
 * 返回 2~3 个主色 + 平均色 + 画面亮度，JS 侧再混色渲染渐变。
 * 不引入 AndroidX Palette 依赖，避免动依赖锁。
 */
public class PaletteModule extends ReactContextBaseJavaModule {
  private static final String TAG = "PaletteModule";
  private static final int TARGET_MIN_SIDE = 48;
  private static final int CONNECT_TIMEOUT_MS = 8000;
  private static final int READ_TIMEOUT_MS = 8000;

  private static final ExecutorService EXECUTOR = Executors.newFixedThreadPool(2);

  PaletteModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "PaletteModule";
  }

  @ReactMethod
  public void extractPalette(String picUrl, ReadableMap headers, Promise promise) {
    if (picUrl == null || picUrl.length() == 0) {
      promise.reject("E_EMPTY_URL", "pic url is empty");
      return;
    }
    EXECUTOR.execute(() -> {
      try {
        Bitmap bitmap = decodeDownsampled(picUrl, headers);
        if (bitmap == null) {
          promise.reject("E_DECODE_FAILED", "bitmap decode failed: " + picUrl);
          return;
        }
        try {
          WritableMap result = quantize(bitmap);
          promise.resolve(result);
        } finally {
          bitmap.recycle();
        }
      } catch (Exception e) {
        Log.w(TAG, "extractPalette failed: " + e.getMessage());
        promise.reject("E_EXTRACT_FAILED", e);
      }
    });
  }

  /** 两遍流式解码：先 inJustDecodeBounds 拿尺寸，算 inSampleSize 后重开流正式解码（HttpInputStream 不可 reset）。 */
  private static Bitmap decodeDownsampled(String picUrl, ReadableMap headers) throws Exception {
    int width, height;
    {
      InputStream in = openStream(picUrl, headers);
      if (in == null) return null;
      try {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeStream(in, null, bounds);
        width = bounds.outWidth;
        height = bounds.outHeight;
      } finally {
        try { in.close(); } catch (Exception ignored) { }
      }
    }
    if (width <= 0 || height <= 0) return null;

    int sampleSize = 1;
    int minSide = Math.min(width, height);
    while (minSide / (sampleSize * 2) >= TARGET_MIN_SIDE) sampleSize *= 2;

    InputStream decodeIn = openStream(picUrl, headers);
    if (decodeIn == null) return null;
    try {
      BitmapFactory.Options opts = new BitmapFactory.Options();
      opts.inSampleSize = sampleSize;
      opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
      return BitmapFactory.decodeStream(decodeIn, null, opts);
    } finally {
      try { decodeIn.close(); } catch (Exception ignored) { }
    }
  }

  private static InputStream openStream(String picUrl, ReadableMap headers) throws Exception {
    String lower = picUrl.toLowerCase(Locale.US);
    if (lower.startsWith("http://") || lower.startsWith("https://")) {
      HttpURLConnection conn = (HttpURLConnection) new URL(picUrl).openConnection();
      conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
      conn.setReadTimeout(READ_TIMEOUT_MS);
      conn.setInstanceFollowRedirects(true);
      if (headers != null) {
        for (Map.Entry<String, Object> entry : headers.toHashMap().entrySet()) {
          if (entry.getValue() != null) conn.setRequestProperty(entry.getKey(), String.valueOf(entry.getValue()));
        }
      }
      int code = conn.getResponseCode();
      if (code < 200 || code >= 300) {
        conn.disconnect();
        throw new Exception("http status " + code);
      }
      return conn.getInputStream();
    }
    String path = picUrl;
    if (lower.startsWith("file://")) {
      path = Uri.parse(picUrl).getPath();
      if (path == null) path = picUrl.substring("file://".length());
      // JS 侧 normalizeFileUri 会对路径做 encodeURIComponent，这里还原
      path = URLDecoder.decode(path.replace("+", "%2B"), "UTF-8");
    }
    return new java.io.FileInputStream(path);
  }

  /** RGB 直方图量化 + 加权评分选主色，返回 colors/average/isDark/luminance。 */
  private static WritableMap quantize(Bitmap bitmap) {
    int w = bitmap.getWidth();
    int h = bitmap.getHeight();
    int[] pixels = new int[w * h];
    bitmap.getPixels(pixels, 0, w, 0, 0, w, h);

    // 4bit/通道 = 4096 桶；每桶记录 r、g、b 累加值和计数
    HashMap<Integer, long[]> buckets = new HashMap<>();
    long sumR = 0, sumG = 0, sumB = 0;
    for (int px : pixels) {
      int a = Color.alpha(px);
      if (a < 128) continue;
      int r = Color.red(px), g = Color.green(px), b = Color.blue(px);
      sumR += r; sumG += g; sumB += b;
      int key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      long[] acc = buckets.get(key);
      if (acc == null) {
        acc = new long[]{0, 0, 0, 0};
        buckets.put(key, acc);
      }
      acc[0] += r; acc[1] += g; acc[2] += b; acc[3]++;
    }

    int total = pixels.length;
    int avgR = (int) (sumR / Math.max(1, total));
    int avgG = (int) (sumG / Math.max(1, total));
    int avgB = (int) (sumB / Math.max(1, total));

    // 评分 = 覆盖数 × (0.15 + 饱和度) × 明度权重（压低近黑近白，避免被暗部/高光带偏）
    List<double[]> scored = new ArrayList<>();  // [r, g, b, score]
    for (long[] acc : buckets.values()) {
      int count = (int) acc[3];
      if (count < Math.max(2, total / 4096)) continue;
      int r = (int) (acc[0] / acc[3]), g = (int) (acc[1] / acc[3]), b = (int) (acc[2] / acc[3]);
      float[] hsv = new float[3];
      Color.RGBToHSV(r, g, b, hsv);
      float v = hsv[2];
      double valueWeight = Math.max(0.1, 1.0 - Math.abs(v - 0.55) * 1.4);
      double score = count * (0.15 + hsv[1]) * valueWeight;
      scored.add(new double[]{r, g, b, score});
    }
    scored.sort((a, b2) -> Double.compare(b2[3], a[3]));

    // 取前 3 个互不相近的颜色（RGB 欧氏距离 >= 60）
    List<double[]> picked = new ArrayList<>();
    for (double[] c : scored) {
      boolean tooClose = false;
      for (double[] p : picked) {
        double dist = Math.sqrt(Math.pow(c[0] - p[0], 2) + Math.pow(c[1] - p[1], 2) + Math.pow(c[2] - p[2], 2));
        if (dist < 60) { tooClose = true; break; }
      }
      if (!tooClose) picked.add(c);
      if (picked.size() >= 3) break;
    }
    if (picked.isEmpty()) picked.add(new double[]{avgR, avgG, avgB, 0});

    WritableArray colors = Arguments.createArray();
    for (double[] p : picked) colors.pushString(toHex((int) p[0], (int) p[1], (int) p[2]));

    double luminance = (0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB) / 255.0;

    WritableMap result = Arguments.createMap();
    result.putArray("colors", colors);
    result.putString("average", toHex(avgR, avgG, avgB));
    result.putBoolean("isDark", luminance < 0.45);
    result.putDouble("luminance", luminance);
    return result;
  }

  private static String toHex(int r, int g, int b) {
    return String.format(Locale.US, "#%02X%02X%02X",
        Math.max(0, Math.min(255, r)), Math.max(0, Math.min(255, g)), Math.max(0, Math.min(255, b)));
  }
}
