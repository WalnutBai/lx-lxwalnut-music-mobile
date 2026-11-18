package com.lxwalnut.music.mobile.audioQuality;

import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.util.Log;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;

/**
 * 读取本地音频文件参数（mime / 码率 / 采样率 / 位深 / 声道）。
 *
 * ## 2026-11-18 第二次重写：先别猜了，全部打日志 + 尽量不碰平台 API
 *
 * 崩溃栈（两次完全一致）：
 * ```
 * libstagefright_foundation.so  __cfi_check_fail
 * ← NuMediaExtractor::getTrackFormat
 * ← android.media.MediaExtractor.getTrackFormat
 * ← AudioQualityModule.readAudioQuality
 * ```
 * 是 **native 层 CFI 校验 trap（SIGTRAP）**，Java try/catch 拦不住，进程直接死。
 * 触发条件是 MediaExtractor 去解某些「残文件 / 伪造容器」。既然不能保证它一定安全，这里：
 *
 * 1. **FLAC / MP3 / WAV / MP4(m4a) 四种容器自己做头解析，完全不调 MediaExtractor**
 *    （2026-11-18 第二次现场实锤：崩的是 `/Movies/MyMvs/周杰伦 - 晴天 [...].mp4`，
 *      `getTrackFormat(0)` 直接踩 trap，所以 MP4 也必须自解析）；
 * 2. 只剩 ogg / ape / asf / content:// 才走 MediaExtractor，且先用体积 + 魔数体检；
 * 3. **每一步都打 `Log.i("LX_AUDIOQ", ...)`**：`adb logcat -s LX_AUDIOQ` 就能看到
 *    每个文件的路径、体积、容器类型、走的哪条解析分支、跳过原因。
 *    万一还是崩，logcat 里最后一条 `LX_AUDIOQ` 就是元凶文件 —— 不用再猜。
 *
 * 日志标签：`LX_AUDIOQ`。常用过滤：
 * `adb logcat -s LX_AUDIOQ:* | findstr /i "skip fail"
 */
public class AudioQualityModule extends ReactContextBaseJavaModule {

  private static final String TAG = "LX_AUDIOQ";

  /** 小于这个体积基本是占位/残文件，交给 MediaExtractor 只会白跑（甚至崩） */
  private static final long MIN_PARSE_SIZE = 8 * 1024;
  /** FLAC / MP3 头读取上限 */
  private static final int HEAD_BUF = 4096;

  public AudioQualityModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "AudioQualityModule";
  }

  @ReactMethod
  public void readAudioQuality(String filePath, Promise promise) {
    String path = filePath == null ? "" : filePath;
    Log.i(TAG, "start path=" + path);
    WritableMap result = Arguments.createMap();
    try {
      if (path.isEmpty()) {
        Log.i(TAG, "skip reason=empty_path");
        promise.resolve(result);
        return;
      }

      // content:// 拿不到随机读的文件句柄：只能走 MediaExtractor，但要先看头
      if (path.startsWith("content://")) {
        Log.i(TAG, "branch=content_uri path=" + path);
        fillByExtractor(result, path, true);
        Log.i(TAG, "done branch=content_uri path=" + path + " mime=" + str(result, "mime"));
        promise.resolve(result);
        return;
      }

      String plain = path.startsWith("file://")
          ? Uri.decode(path.substring("file://".length()))
          : path;
      File file = new File(plain);
      if (!file.isFile()) {
        Log.i(TAG, "skip reason=not_file path=" + plain);
        promise.resolve(result);
        return;
      }
      long size = file.length();
      Log.i(TAG, "file path=" + plain + " size=" + size);
      if (size < MIN_PARSE_SIZE) {
        Log.i(TAG, "skip reason=too_small size=" + size + " path=" + plain);
        promise.resolve(result);
        return;
      }

      byte[] head = readHead(file, HEAD_BUF);
      if (head == null) {
        Log.i(TAG, "skip reason=head_read_failed path=" + plain);
        promise.resolve(result);
        return;
      }
      int kind = classifyHeader(head);
      Log.i(TAG, "classify kind=" + kindName(kind) + " path=" + plain);

      if (kind == KIND_FLAC) {
        // 自解析 STREAMINFO，绝不进 MediaExtractor
        boolean ok = parseFlac(result, file, plain);
        if (!ok) Log.i(TAG, "skip reason=flac_parse_failed path=" + plain);
      } else if (kind == KIND_MP3) {
        boolean ok = parseMp3(result, file, plain);
        if (!ok) Log.i(TAG, "skip reason=mp3_parse_failed path=" + plain);
      } else if (kind == KIND_WAV) {
        boolean ok = parseWav(result, file, plain);
        if (!ok) Log.i(TAG, "skip reason=wav_parse_failed path=" + plain);
      } else if (kind == KIND_MP4) {
        // 2026-11-18 第二次现场：崩的是 /storage/emulated/0/Movies/MyMvs/周杰伦 - 晴天 [...].mp4，
        // 崩在 getTrackFormat(0)（视频轨）。MP4/M4A 也必须自解析，绝不再碰 MediaExtractor。
        boolean ok = parseMp4(result, file, plain);
        if (!ok) Log.i(TAG, "skip reason=mp4_parse_failed path=" + plain);
      } else if (kind == KIND_UNKNOWN) {
        Log.i(TAG, "skip reason=unknown_container path=" + plain);
      } else {
        // 只剩 ogg / ape / asf 这类少见容器才借 MediaExtractor（前面已过魔数体检）
        fillByExtractor(result, plain, false);
      }

      Log.i(TAG, "done path=" + plain
          + " mime=" + str(result, "mime")
          + " bitRate=" + num(result, "bitRate")
          + " sampleRate=" + num(result, "sampleRate")
          + " bitDepth=" + num(result, "bitDepth")
          + " channels=" + num(result, "channels"));
      promise.resolve(result);
    } catch (Throwable e) {
      // 注意：CFI trap 是 native abort，catch 不到；这里只兜 Java 层异常
      Log.i(TAG, "exception path=" + path + " err=" + e);
      promise.resolve(result);
    }
  }

  /* ───────────────────────── 分支 1：FLAC 自解析 ───────────────────────── */

  /**
   * FLAC 头：`fLaC` + 若干 METADATA_BLOCK，第一块必是 STREAMINFO(34 字节)。
   * STREAMINFO 尾部 8 字节打包了 sampleRate(20) / channels-1(3) / bps-1(5) / totalSamples(36)，
   * 码率用 体积 ÷ 时长 估。**全程只读头，不碰任何平台解析器。**
   */
  private boolean parseFlac(WritableMap out, File file, String path) {
    try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
      byte[] magic = new byte[4];
      raf.readFully(magic);
      if (!"fLaC".equals(new String(magic, StandardCharsets.ISO_8859_1))) {
        Log.i(TAG, "flac bad_magic path=" + path);
        return false;
      }
      byte[] hdr = new byte[4];
      raf.readFully(hdr);
      int type = hdr[0] & 0x7F;
      int len = ((hdr[1] & 0xFF) << 16) | ((hdr[2] & 0xFF) << 8) | (hdr[3] & 0xFF);
      if (type != 0 || len < 34) {
        Log.i(TAG, "flac no_streaminfo type=" + type + " len=" + len + " path=" + path);
        return false;
      }
      byte[] info = new byte[34];
      raf.readFully(info);
      long packed = 0;
      for (int i = 10; i < 18; i++) {
        packed = (packed << 8) | (info[i] & 0xFFL);
      }
      int sampleRate = (int) ((packed >>> 44) & 0xFFFFF);
      int channels = (int) ((packed >>> 41) & 0x07) + 1;
      int bitDepth = (int) ((packed >>> 36) & 0x1F) + 1;
      long totalSamples = packed & 0xFFFFFFFFFL;
      if (sampleRate <= 0 || channels <= 0) {
        Log.i(TAG, "flac bad_streaminfo sr=" + sampleRate + " ch=" + channels + " path=" + path);
        return false;
      }
      double durationSec = totalSamples > 0 ? (totalSamples / (double) sampleRate) : 0;
      int bitRate = durationSec > 0 ? (int) (file.length() * 8 / durationSec) : 0;
      out.putString("mime", "audio/flac");
      out.putDouble("sampleRate", sampleRate);
      out.putDouble("channels", channels);
      out.putDouble("bitDepth", bitDepth);
      out.putDouble("bitRate", bitRate);
      Log.i(TAG, "flac parsed sr=" + sampleRate + " ch=" + channels + " bps=" + bitDepth
          + " samples=" + totalSamples + " bitRate=" + bitRate);
      return true;
    } catch (Exception e) {
      Log.i(TAG, "flac exception path=" + path + " err=" + e);
      return false;
    }
  }

  /* ───────────────────────── 分支 2：MP3 自解析 ───────────────────────── */

  private static final int[] MP3_BITRATE_V1_L3 =
      {0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0};
  private static final int[] MP3_BITRATE_V2_L3 =
      {0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0};
  private static final int[] MP3_SR_V1 = {44100, 48000, 32000, 0};
  private static final int[] MP3_SR_V2 = {22050, 24000, 16000, 0};
  private static final int[] MP3_SR_V25 = {11025, 12000, 8000, 0};

  private boolean parseMp3(WritableMap out, File file, String path) {
    try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
      int limit = (int) Math.min(file.length(), HEAD_BUF);
      byte[] buf = new byte[limit];
      raf.readFully(buf);

      int offset = 0;
      // 跳过 ID3v2
      if (limit > 10 && buf[0] == 'I' && buf[1] == 'D' && buf[2] == '3') {
        int tagSize = ((buf[6] & 0x7F) << 21) | ((buf[7] & 0x7F) << 14)
            | ((buf[8] & 0x7F) << 7) | (buf[9] & 0x7F);
        offset = 10 + tagSize;
        Log.i(TAG, "mp3 id3v2 tagSize=" + tagSize + " offset=" + offset);
      }
      for (int i = offset; i + 4 <= limit; i++) {
        if ((buf[i] & 0xFF) != 0xFF || (buf[i + 1] & 0xE0) != 0xE0) continue;
        int b1 = buf[i + 1] & 0xFF;
        int b2 = buf[i + 2] & 0xFF;
        int b3 = buf[i + 3] & 0xFF;
        int versionBits = (b1 >>> 3) & 0x03; // 0=2.5 2=2 3=1
        int layerBits = (b1 >>> 1) & 0x03;   // 1=Layer III
        if (versionBits == 1 || layerBits != 1) continue;
        int bitrateIndex = (b2 >>> 4) & 0x0F;
        int srIndex = (b2 >>> 2) & 0x03;
        int channelMode = (b3 >>> 6) & 0x03;
        if (bitrateIndex == 0 || bitrateIndex == 15 || srIndex == 3) continue;

        int bitRate = (versionBits == 3 ? MP3_BITRATE_V1_L3 : MP3_BITRATE_V2_L3)[bitrateIndex];
        int sampleRate = (versionBits == 3 ? MP3_SR_V1
            : versionBits == 2 ? MP3_SR_V2 : MP3_SR_V25)[srIndex];
        int channels = channelMode == 3 ? 1 : 2;
        if (bitRate <= 0 || sampleRate <= 0) continue;
        out.putString("mime", "audio/mpeg");
        out.putDouble("bitRate", bitRate * 1000);
        out.putDouble("sampleRate", sampleRate);
        out.putDouble("channels", channels);
        out.putDouble("bitDepth", 0);
        Log.i(TAG, "mp3 parsed frameOffset=" + i + " bitRate=" + bitRate + "k sr=" + sampleRate
            + " ch=" + channels);
        return true;
      }
      Log.i(TAG, "mp3 no_frame_found path=" + path);
      return false;
    } catch (Exception e) {
      Log.i(TAG, "mp3 exception path=" + path + " err=" + e);
      return false;
    }
  }

  /* ───────────────────────── 分支 3：WAV 自解析 ───────────────────────── */

  private boolean parseWav(WritableMap out, File file, String path) {
    try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
      byte[] buf = new byte[(int) Math.min(file.length(), HEAD_BUF)];
      raf.readFully(buf);
      int i = 12; // 跳过 RIFF + size + WAVE
      while (i + 8 <= buf.length) {
        String id = new String(buf, i, 4, StandardCharsets.ISO_8859_1);
        int size = (buf[i + 4] & 0xFF) | ((buf[i + 5] & 0xFF) << 8)
            | ((buf[i + 6] & 0xFF) << 16) | ((buf[i + 7] & 0xFF) << 24);
        if ("fmt ".equals(id) && i + 8 + 16 <= buf.length) {
          int p = i + 8;
          int channels = (buf[p + 2] & 0xFF) | ((buf[p + 3] & 0xFF) << 8);
          int sampleRate = (buf[p + 4] & 0xFF) | ((buf[p + 5] & 0xFF) << 8)
              | ((buf[p + 6] & 0xFF) << 16) | ((buf[p + 7] & 0xFF) << 24);
          int byteRate = (buf[p + 8] & 0xFF) | ((buf[p + 9] & 0xFF) << 8)
              | ((buf[p + 10] & 0xFF) << 16) | ((buf[p + 11] & 0xFF) << 24);
          int bits = (buf[p + 14] & 0xFF) | ((buf[p + 15] & 0xFF) << 8);
          if (channels <= 0 || sampleRate <= 0) return false;
          out.putString("mime", "audio/wav");
          out.putDouble("channels", channels);
          out.putDouble("sampleRate", sampleRate);
          out.putDouble("bitDepth", bits);
          out.putDouble("bitRate", byteRate > 0 ? byteRate * 8 : bits * sampleRate * channels);
          Log.i(TAG, "wav parsed sr=" + sampleRate + " ch=" + channels + " bits=" + bits);
          return true;
        }
        if (size <= 0) break;
        i += 8 + size + (size & 1);
      }
      Log.i(TAG, "wav no_fmt_chunk path=" + path);
      return false;
    } catch (Exception e) {
      Log.i(TAG, "wav exception path=" + path + " err=" + e);
      return false;
    }
  }

  /* ───────────────────────── 分支 4：MP4 / M4A 自解析 ───────────────────────── */

  /**
   * MP4 家族（含 .m4a / .mp4 视频）：只按 box 结构读 `moov`，**绝不调 MediaExtractor**。
   *
   * 现场（2026-11-18 13:26）崩的就是：
   * `/storage/emulated/0/Movies/MyMvs/周杰伦 - 晴天 [mv-tx-k0034oyg4ni].mp4`
   * → `trackCount=2` → `getTrackFormat(0)`（视频轨）→ 平台 CFI trap。
   * 这里改成：找 `mdia/hdlr == soun` 的轨，从 `stsd` 的音频 sample entry 直接拿
   * 声道 / 位深 / 采样率（`AudioSampleEntry` 布局是公开固定的），时长从 `mvhd` 取。
   * 找不到音频轨（纯视频）就返回 false，音质留空。
   */
  private boolean parseMp4(WritableMap out, File file, String path) {
    try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
      long fileLen = raf.length();
      Box moov = findBox(raf, 0, fileLen, "moov");
      if (moov == null) {
        Log.i(TAG, "mp4 no_moov path=" + path);
        return false;
      }
      Log.i(TAG, "mp4 moov offset=" + moov.start + " size=" + moov.size);

      double durationSec = readMp4Duration(raf, moov);
      long end = moov.start + moov.size;
      long off = moov.content;
      int guard = 0;
      while (off + 8 <= end && guard++ < 512) {
        Box trak = readBox(raf, off, end);
        if (trak == null) break;
        long next = trak.start + trak.size;
        if ("trak".equals(trak.type)) {
          Box mdia = findBox(raf, trak.content, next, "mdia");
          if (mdia != null) {
            Box hdlr = findBox(raf, mdia.content, mdia.start + mdia.size, "hdlr");
            String handler = hdlr == null ? "" : readHandlerType(raf, hdlr);
            Log.i(TAG, "mp4 trak handler=" + handler);
            if ("soun".equals(handler)) {
              Box minf = findBox(raf, mdia.content, mdia.start + mdia.size, "minf");
              Box stbl = minf == null
                  ? null : findBox(raf, minf.content, minf.start + minf.size, "stbl");
              Box stsd = stbl == null
                  ? null : findBox(raf, stbl.content, stbl.start + stbl.size, "stsd");
              if (stsd != null && fillMp4AudioEntry(raf, stsd, out, fileLen, durationSec, path)) {
                return true;
              }
            }
          }
        }
        if (next <= off) break;
        off = next;
      }
      Log.i(TAG, "mp4 no_audio_trak path=" + path);
      return false;
    } catch (Exception e) {
      Log.i(TAG, "mp4 exception path=" + path + " err=" + e);
      return false;
    }
  }

  private static double readMp4Duration(RandomAccessFile raf, Box moov) throws Exception {
    Box mvhd = findBox(raf, moov.content, moov.start + moov.size, "mvhd");
    if (mvhd == null) return 0;
    raf.seek(mvhd.content);
    int version = raf.read();
    raf.skipBytes(3);
    if (version == 1) {
      raf.skipBytes(16);
      long timescale = readU32(raf);
      long duration = raf.readLong();
      return timescale > 0 ? duration / (double) timescale : 0;
    }
    raf.skipBytes(8);
    long timescale = readU32(raf);
    long duration = readU32(raf);
    return timescale > 0 ? duration / (double) timescale : 0;
  }

  private static String readHandlerType(RandomAccessFile raf, Box hdlr) throws Exception {
    raf.seek(hdlr.content + 8);
    byte[] t = new byte[4];
    raf.readFully(t);
    return new String(t, StandardCharsets.ISO_8859_1);
  }

  /** `stsd` 里第一条 sample entry：AudioSampleEntry 的字段偏移是固定的 */
  private boolean fillMp4AudioEntry(RandomAccessFile raf, Box stsd, WritableMap out,
      long fileLen, double durationSec, String path) throws Exception {
    long entryOff = stsd.content + 8; // version/flags(4) + entry_count(4)
    Box entry = readBox(raf, entryOff, stsd.start + stsd.size);
    if (entry == null) return false;
    String format = entry.type;
    raf.seek(entry.content);
    raf.skipBytes(16); // reserved(6) drefIdx(2) version(2) revision(2) vendor(4)
    int channels = ((raf.read() & 0xFF) << 8) | (raf.read() & 0xFF);
    int sampleSize = ((raf.read() & 0xFF) << 8) | (raf.read() & 0xFF);
    raf.skipBytes(4); // compressionid(2) + packetsize(2)
    long srFixed = readU32(raf);
    int sampleRate = (int) (srFixed >>> 16);
    if (channels <= 0 || sampleRate <= 0) {
      Log.i(TAG, "mp4 bad_entry format=" + format + " ch=" + channels
          + " sr=" + sampleRate + " path=" + path);
      return false;
    }
    String mime;
    int bitDepth = 0;
    if ("alac".equals(format)) {
      mime = "audio/alac";
      bitDepth = sampleSize > 0 ? sampleSize : 16;
    } else if ("ac-3".equals(format)) {
      mime = "audio/ac-3";
    } else if ("ec-3".equals(format)) {
      mime = "audio/ec-3";
    } else if ("fLaC".equals(format)) {
      mime = "audio/flac";
      bitDepth = sampleSize;
    } else {
      mime = "audio/mp4a-latm"; // AAC 系
    }
    int bitRate = durationSec > 0 ? (int) (fileLen * 8 / durationSec) : 0;
    out.putString("mime", mime);
    out.putDouble("channels", channels);
    out.putDouble("sampleRate", sampleRate);
    out.putDouble("bitDepth", bitDepth);
    out.putDouble("bitRate", bitRate);
    Log.i(TAG, "mp4 parsed format=" + format + " mime=" + mime + " ch=" + channels
        + " sr=" + sampleRate + " bits=" + bitDepth + " bitRate=" + bitRate);
    return true;
  }

  private static final class Box {
    long start;
    long size;
    String type;
    long content;
  }

  private static Box readBox(RandomAccessFile raf, long offset, long limit) throws Exception {
    if (offset + 8 > limit) return null;
    raf.seek(offset);
    long size = readU32(raf);
    byte[] t = new byte[4];
    raf.readFully(t);
    String type = new String(t, StandardCharsets.ISO_8859_1);
    long content = offset + 8;
    if (size == 1) {
      long size64 = raf.readLong();
      if (size64 < 16) return null;
      size = size64;
      content = offset + 16;
    } else if (size == 0) {
      size = limit - offset;
    }
    if (size < 8) return null;
    Box box = new Box();
    box.start = offset;
    box.size = size;
    box.type = type;
    box.content = content;
    return box;
  }

  /** 只在 [from,to) 这一层里找（MP4 层级明确，不递归遍历整棵树） */
  private static Box findBox(RandomAccessFile raf, long from, long to, String type)
      throws Exception {
    long off = from;
    int guard = 0;
    while (off + 8 <= to && guard++ < 4096) {
      Box b = readBox(raf, off, to);
      if (b == null) return null;
      if (type.equals(b.type)) return b;
      long next = b.start + b.size;
      if (next <= off) return null;
      off = next;
    }
    return null;
  }

  private static long readU32(RandomAccessFile raf) throws Exception {
    return ((long) (raf.read() & 0xFF) << 24)
        | ((long) (raf.read() & 0xFF) << 16)
        | ((long) (raf.read() & 0xFF) << 8)
        | (raf.read() & 0xFFL);
  }

  /* ───────────────────────── 分支 5：MediaExtractor（仅余下少见容器） ───────────────────────── */

  private void fillByExtractor(WritableMap out, String filePath, boolean contentUri) {
    Log.i(TAG, "extractor begin path=" + filePath + " contentUri=" + contentUri);
    MediaExtractor extractor = new MediaExtractor();
    try {
      if (contentUri || filePath.startsWith("file://")) {
        extractor.setDataSource(getReactApplicationContext(), Uri.parse(filePath), null);
      } else {
        extractor.setDataSource(filePath);
      }
      int count = extractor.getTrackCount();
      Log.i(TAG, "extractor trackCount=" + count + " path=" + filePath);
      for (int i = 0; i < count; i++) {
        Log.i(TAG, "extractor getTrackFormat i=" + i + " path=" + filePath);
        MediaFormat format = extractor.getTrackFormat(i);
        String mime = format.getString(MediaFormat.KEY_MIME);
        Log.i(TAG, "extractor track i=" + i + " mime=" + mime);
        if (mime != null && mime.startsWith("audio/")) {
          out.putString("mime", getString(format, MediaFormat.KEY_MIME, ""));
          out.putDouble("bitRate", getInt(format, MediaFormat.KEY_BIT_RATE));
          out.putDouble("sampleRate", getInt(format, MediaFormat.KEY_SAMPLE_RATE));
          out.putDouble("bitDepth", getInt(format, "bits-per-sample"));
          out.putDouble("channels", getInt(format, MediaFormat.KEY_CHANNEL_COUNT));
          break;
        }
      }
    } catch (Throwable e) {
      Log.i(TAG, "extractor failed path=" + filePath + " err=" + e);
    } finally {
      try {
        extractor.release();
      } catch (Throwable ignored) {
      }
    }
  }

  /* ───────────────────────── 容器识别 ───────────────────────── */

  private static final int KIND_UNKNOWN = 0;
  private static final int KIND_OTHER = 1;
  private static final int KIND_FLAC = 2;
  private static final int KIND_MP3 = 3;
  private static final int KIND_WAV = 4;
  private static final int KIND_MP4 = 5;

  private static String kindName(int kind) {
    switch (kind) {
      case KIND_FLAC: return "flac";
      case KIND_MP3: return "mp3";
      case KIND_WAV: return "wav";
      case KIND_MP4: return "mp4";
      case KIND_OTHER: return "other";
      default: return "unknown";
    }
  }

  private static int classifyHeader(byte[] head) {
    if (head == null || head.length < 4) return KIND_UNKNOWN;
    String tag4 = new String(head, 0, 4, StandardCharsets.ISO_8859_1);
    if ("fLaC".equals(tag4)) return KIND_FLAC;
    if ("RIFF".equals(tag4)) return KIND_WAV;
    if (tag4.startsWith("ID3")) return KIND_MP3;
    if ((head[0] & 0xFF) == 0xFF && (head[1] & 0xE0) == 0xE0) return KIND_MP3;
    if ("OggS".equals(tag4)) return KIND_OTHER;
    if ("MAC ".equals(tag4)) return KIND_OTHER;
    if (head.length >= 8
        && "ftyp".equals(new String(head, 4, 4, StandardCharsets.ISO_8859_1))) return KIND_MP4;
    if ((head[0] & 0xFF) == 0x30 && (head[1] & 0xFF) == 0x26
        && (head[2] & 0xFF) == 0xB2 && (head[3] & 0xFF) == 0x75) return KIND_OTHER; // ASF/WMA
    return KIND_UNKNOWN;
  }

  private static byte[] readHead(File file, int length) {
    byte[] head = new byte[length];
    try (InputStream in = new FileInputStream(file)) {
      int n = in.read(head);
      if (n < 4) return null;
      return head;
    } catch (Exception e) {
      return null;
    }
  }

  /** WritableMap 缺 key 时 getXxx 会抛异常，日志里统一走这两个安全读取 */
  private static String str(WritableMap map, String key) {
    try {
      if (map.hasKey(key)) {
        String v = map.getString(key);
        return v != null ? v : "";
      }
    } catch (Exception ignored) {
    }
    return "";
  }

  private static double num(WritableMap map, String key) {
    try {
      if (map.hasKey(key)) return map.getDouble(key);
    } catch (Exception ignored) {
    }
    return 0;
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
