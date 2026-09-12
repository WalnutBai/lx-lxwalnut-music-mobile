package com.lxwalnut.music.mobile.soda;

import android.util.Base64;
import android.util.Log;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;

/**
 * 汽水音乐（Soda）音频解密原生模块
 *
 * 汽水音频 = MP4 容器 + AES-128-CTR 样本级加密（stsd 标 enca）。
 * 本模块在 Android 原生后台线程（非 JS 线程）完成：读取加密文件 -> Spade 提取密钥 ->
 * 解析 MP4 box -> 逐 sample（含 subsample）CTR 解密 -> stsd enca 改回原编码 -> 写解密文件。
 *
 * 对照 go-music-dl 依赖的 github.com/guohuiyuan/music-lib/soda/crypto.go 移植；
 * AES-ECB 用 javax.crypto（密钥扩展一次，逐 16 字节块复用），原生速度对标 Go，且全程不占 JS 主线程。
 */
public class SodaDecryptModule extends ReactContextBaseJavaModule {
  private static final String TAG = "SodaDecrypt";

  // 在独立后台线程池执行解密，避免阻塞 JS 主线程（@ReactMethod 默认跑在 JS 线程）。
  // Promise 在后台线程 resolve，RN 桥会负责把结果序列化回 JS 线程。
  private static final ExecutorService DECRYPT_EXECUTOR = Executors.newFixedThreadPool(
      Math.max(2, Runtime.getRuntime().availableProcessors()));

  SodaDecryptModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "SodaDecrypt";
  }

  /**
   * 解密一首加密音频。
   * @param encPath 已下载的加密文件路径（由 JS 侧 RNFetchBlob 下载）
   * @param playAuth 从 url_player_info 拿到的 PlayAuth（base64）
   * @param decPath 输出解密文件路径
   */
  @ReactMethod
  public void decryptSodaAudio(String encPath, String playAuth, String decPath, Promise promise) {
    DECRYPT_EXECUTOR.execute(() -> {
      try {
        byte[] data = readFile(encPath);
        if (data == null || data.length == 0) {
          promise.reject("ERR_EMPTY", "encrypted file is empty: " + encPath);
          return;
        }
        long t0 = System.currentTimeMillis();
        byte[] out = decrypt(data, playAuth);
        if (out == null) {
          Log.w(TAG, "decrypt returned null (key/box parse failed)");
          promise.reject("ERR_DECRYPT", "decrypt failed");
          return;
        }
        writeFile(decPath, out);
        long cost = System.currentTimeMillis() - t0;
        Log.i(TAG, "decrypted " + data.length + " -> " + out.length + " bytes in " + cost + "ms");
        promise.resolve(decPath);
      } catch (Exception e) {
        Log.e(TAG, "decryptSodaAudio error", e);
        promise.reject("ERR_EXCEPTION", e.getMessage());
      }
    });
  }

  // ===================== 文件 IO =====================

  private static byte[] readFile(String path) throws IOException {
    File f = new File(path);
    if (!f.exists()) return null;
    long len = f.length();
    ByteArrayOutputStream bos = new ByteArrayOutputStream((int) Math.min(len, Integer.MAX_VALUE));
    try (FileInputStream fis = new FileInputStream(f)) {
      byte[] buf = new byte[1 << 16];
      int n;
      while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
    }
    return bos.toByteArray();
  }

  private static void writeFile(String path, byte[] data) throws IOException {
    try (FileOutputStream fos = new FileOutputStream(path)) {
      fos.write(data);
    }
  }

  // ===================== 主解密流程 =====================

  private static final byte[] ENCA = {0x65, 0x6e, 0x63, 0x61};        // 'enca'
  private static final byte[] SPADE_PREFIX = {(byte) 0xfa, 0x55};     // spade key prefix

  private static byte[] decrypt(byte[] fileData, String playAuth) {
    String hexKey = extractKey(playAuth);
    if (hexKey == null) {
      Log.w(TAG, "key extraction failed");
      return null;
    }
    byte[] keyBytes = hexToBytes(hexKey);
    if (keyBytes == null || keyBytes.length != 16) {
      Log.w(TAG, "invalid key length: " + (keyBytes == null ? "null" : keyBytes.length));
      return null;
    }

    int[] moov = findBox(fileData, "moov", 0, fileData.length);
    if (moov == null) return null;
    int[] trak = findBox(fileData, "trak", moov[0] + 8, moov[0] + moov[1]);
    if (trak == null) return null;
    int[] mdia = findBox(fileData, "mdia", trak[0] + 8, trak[0] + trak[1]);
    if (mdia == null) return null;
    int[] minf = findBox(fileData, "minf", mdia[0] + 8, mdia[0] + mdia[1]);
    if (minf == null) return null;
    int[] stbl = findBox(fileData, "stbl", minf[0] + 8, minf[0] + minf[1]);
    if (stbl == null) return null;

    // stsz -> sample sizes
    int[] stsz = findBox(fileData, "stsz", stbl[0] + 8, stbl[0] + stbl[1]);
    if (stsz == null) return null;
    int sampleSizeFixed = readUInt32BE(fileData, stsz[0] + 8 + 4);
    int sampleCount = readUInt32BE(fileData, stsz[0] + 8 + 8);
    List<Integer> sampleSizes = new ArrayList<>(sampleCount);
    if (sampleSizeFixed != 0) {
      for (int i = 0; i < sampleCount; i++) sampleSizes.add(sampleSizeFixed);
    } else {
      for (int i = 0; i < sampleCount; i++) {
        sampleSizes.add(readUInt32BE(fileData, stsz[0] + 8 + 12 + i * 4));
      }
    }

    // senc -> per-sample IV / subsamples
    int[] senc = findBox(fileData, "senc", moov[0] + 8, moov[0] + moov[1]);
    if (senc == null) senc = findBox(fileData, "senc", stbl[0] + 8, stbl[0] + stbl[1]);
    if (senc == null) return null;

    int ivSize = defaultPerSampleIVSize(fileData, stbl[0], stbl[0] + stbl[1]);
    List<SencSample> sencSamples = parseSenc(
        Arrays.copyOfRange(fileData, senc[0] + 8, senc[0] + senc[1]), ivSize);

    // mdat -> media data
    int[] mdat = findBox(fileData, "mdat", 0, fileData.length);
    if (mdat == null) return null;

    // 原地解密副本
    byte[] output = fileData.clone();
    Cipher aes;
    try {
      aes = Cipher.getInstance("AES/ECB/NoPadding");
      aes.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(keyBytes, "AES"));
    } catch (Exception e) {
      Log.e(TAG, "cipher init failed", e);
      return null;
    }

    int readPtr = mdat[0] + 8;
    for (int i = 0; i < sampleSizes.size(); i++) {
      int sz = sampleSizes.get(i);
      if (readPtr + sz > fileData.length) break;
      if (i < sencSamples.size()) {
        decryptSencSample(output, readPtr, sz, sencSamples.get(i), aes);
      }
      readPtr += sz;
    }

    // stsd: enca -> 原编码
    int[] stsd = findBox(output, "stsd", stbl[0] + 8, stbl[0] + stbl[1]);
    if (stsd != null) {
      byte[] stsdData = Arrays.copyOfRange(output, stsd[0], stsd[0] + stsd[1]);
      int encaIndexRel = indexOf(stsdData, ENCA, 0, stsdData.length);
      if (encaIndexRel >= 0) {
        byte[] fmt = originalSampleFormat(stsdData);
        System.arraycopy(fmt, 0, output, stsd[0] + encaIndexRel, 4);
      }
    }

    return output;
  }

  // ===================== AES-CTR =====================

  private static void decryptSencSample(byte[] output, int sampleOffset, int sampleLen,
                                         SencSample sample, Cipher aes) {
    byte[] counter = new byte[16];
    System.arraycopy(sample.iv, 0, counter, 0, 16);

    if (sample.subs.isEmpty()) {
      xorRange(output, sampleOffset, sampleOffset + sampleLen, counter, aes);
      return;
    }
    int pos = 0;
    for (Sub sub : sample.subs) {
      if (sub.clear > 0) {
        pos += Math.min(sub.clear, sampleLen - pos);
      }
      if (pos >= sampleLen) break;
      int encEnd = Math.min(pos + sub.encrypted, sampleLen);
      xorRange(output, sampleOffset + pos, sampleOffset + encEnd, counter, aes);
      pos = encEnd;
      if (pos >= sampleLen) break;
    }
  }

  private static void xorRange(byte[] output, int from, int to, byte[] counter, Cipher aes) {
    for (int off = from; off < to; off += 16) {
      byte[] ks;
      try {
        ks = aes.doFinal(counter); // ks = AES_ECB(key, counter)
      } catch (Exception e) {
        Log.e(TAG, "aes doFinal failed", e);
        return;
      }
      int n = Math.min(16, to - off);
      for (int j = 0; j < n; j++) output[off + j] ^= ks[j];
      // 计数器大端递增（最低有效字节在 index 15）
      for (int k = 15; k >= 0; k--) {
        counter[k]++;
        if (counter[k] != 0) break;
      }
    }
  }

  // ===================== Spade 密钥提取 =====================

  private static String extractKey(String playAuth) {
    if (playAuth == null) return null;
    byte[] bytes;
    try {
      bytes = Base64.decode(playAuth, Base64.DEFAULT);
    } catch (Exception e) {
      return null;
    }
    if (bytes.length < 3) return null;
    int paddingLength = (bytes[0] ^ bytes[1] ^ bytes[2]) - 48;
    if (bytes.length < paddingLength + 2) return null;
    byte[] inner = Arrays.copyOfRange(bytes, 1, bytes.length - paddingLength);
    byte[] tmpBuff = decryptSpadeInner(inner);
    if (tmpBuff.length == 0) return null;
    int endIndex = 1 + (bytes.length - paddingLength - 2) - decodeBase36(tmpBuff[0] & 0xff);
    int end = Math.min(endIndex, tmpBuff.length);
    if (end <= 1) return null;
    return new String(tmpBuff, 1, end - 1, StandardCharsets.UTF_8);
  }

  private static byte[] decryptSpadeInner(byte[] inner) {
    byte[] result = new byte[inner.length];
    byte[] buff = new byte[SPADE_PREFIX.length + inner.length];
    System.arraycopy(SPADE_PREFIX, 0, buff, 0, SPADE_PREFIX.length);
    System.arraycopy(inner, 0, buff, SPADE_PREFIX.length, inner.length);
    for (int i = 0; i < result.length; i++) {
      int raw = (inner[i] ^ buff[i]) - bitCount(i) - 21;
      result[i] = (byte) (raw >= 0 ? raw : (((raw % 255) + 255) % 255));
    }
    return result;
  }

  private static int bitCount(int value) {
    int current = value & 0xffffffff;
    current -= (current >>> 1) & 0x55555555;
    current = (current & 0x33333333) + ((current >>> 2) & 0x33333333);
    return (((current + (current >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }

  private static int decodeBase36(int value) {
    if (value >= 48 && value <= 57) return value - 48;
    if (value >= 97 && value <= 122) return value - 97 + 10;
    return 0xff;
  }

  // ===================== MP4 box 解析 =====================

  private static int readUInt32BE(byte[] data, int offset) {
    return ((data[offset] & 0xff) << 24)
        | ((data[offset + 1] & 0xff) << 16)
        | ((data[offset + 2] & 0xff) << 8)
        | (data[offset + 3] & 0xff);
  }

  private static int readUInt16BE(byte[] data, int offset) {
    return ((data[offset] & 0xff) << 8) | (data[offset + 1] & 0xff);
  }

  private static String bytesToAscii(byte[] data, int start, int len) {
    StringBuilder sb = new StringBuilder(len);
    for (int i = 0; i < len; i++) sb.append((char) (data[start + i] & 0xff));
    return sb.toString();
  }

  private static int indexOf(byte[] haystack, byte[] needle, int from, int to) {
    if (needle.length == 0 || haystack.length < needle.length) return -1;
    outer:
    for (int i = from; i + needle.length <= to; i++) {
      for (int j = 0; j < needle.length; j++) {
        if (haystack[i + j] != needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  }

  private static int[] findBox(byte[] data, String type, int start, int end) {
    int pos = start;
    while (pos + 8 <= end) {
      int size = readUInt32BE(data, pos);
      if (size < 8 || pos + size > end) break;
      String cur = bytesToAscii(data, pos + 4, 4);
      if (cur.equals(type)) return new int[]{pos, size};
      pos += size;
    }
    return null;
  }

  private static int boxChildOffset(String type, int offset, int headerSize) {
    switch (type) {
      case "moov":
      case "trak":
      case "mdia":
      case "minf":
      case "stbl":
      case "sinf":
      case "schi":
        return offset + headerSize;
      case "stsd":
        return offset + headerSize + 8;
      case "enca":
      case "mp4a":
      case "alac":
      case "fLaC":
        return offset + headerSize + 28;
      default:
        return -1;
    }
  }

  private static int[] findBoxDeep(byte[] data, String type, int start, int end) {
    if (end > data.length) end = data.length;
    int pos = start;
    while (pos + 8 <= end) {
      int size = readUInt32BE(data, pos);
      int headerSize = 8;
      if (size == 1) {
        if (pos + 16 > end) break;
        size = readUInt32BE(data, pos + 8);
        headerSize = 16;
        if (size < headerSize || pos + size > end) break;
      } else if (size < 8 || pos + size > end) {
        break;
      }
      String cur = bytesToAscii(data, pos + 4, 4);
      if (cur.equals(type)) return new int[]{pos, size};
      int childStart = boxChildOffset(cur, pos, headerSize);
      if (childStart >= 0 && childStart < pos + size) {
        int[] found = findBoxDeep(data, type, childStart, pos + size);
        if (found != null) return found;
      }
      pos += size;
    }
    return null;
  }

  private static int defaultPerSampleIVSize(byte[] data, int start, int end) {
    int[] tenc = findBoxDeep(data, "tenc", start, end);
    if (tenc == null || (tenc[1] - 8) < 8) return 8;
    int dataLen = tenc[1] - 8;
    if (dataLen < 8) return 8;
    int ivSize = data[tenc[0] + 8 + 7] & 0xff;
    if (ivSize == 8 || ivSize == 16) return ivSize;
    return 8;
  }

  private static List<SencSample> parseSenc(byte[] data, int ivSize) {
    List<SencSample> samples = new ArrayList<>();
    if (data.length < 8) return samples;
    if (ivSize != 8 && ivSize != 16) ivSize = 8;
    int flags = readUInt32BE(data, 0) & 0x00ffffff;
    int sampleCount = readUInt32BE(data, 4);
    int ptr = 8;
    boolean hasSubsamples = (flags & 0x02) != 0;
    for (int i = 0; i < sampleCount; i++) {
      if (ptr + ivSize > data.length) break;
      byte[] iv = new byte[16];
      System.arraycopy(data, ptr, iv, 0, ivSize);
      ptr += ivSize;
      List<Sub> subs = new ArrayList<>();
      if (hasSubsamples) {
        if (ptr + 2 > data.length) break;
        int subCount = readUInt16BE(data, ptr);
        ptr += 2;
        if (ptr + subCount * 6 > data.length) break;
        for (int j = 0; j < subCount; j++) {
          subs.add(new Sub(readUInt16BE(data, ptr), readUInt32BE(data, ptr + 2)));
          ptr += 6;
        }
      }
      samples.add(new SencSample(iv, subs));
    }
    return samples;
  }

  private static byte[] originalSampleFormat(byte[] stsdData) {
    byte[] frma = {0x66, 0x72, 0x6d, 0x61}; // 'frma'
    int idx = indexOf(stsdData, frma, 0, stsdData.length);
    if (idx < 4 || idx + 8 > stsdData.length) return ENCA;
    int size = readUInt32BE(stsdData, idx - 4);
    if (size < 12 || idx - 4 + size > stsdData.length) return ENCA;
    return Arrays.copyOfRange(stsdData, idx + 4, idx + 8);
  }

  private static byte[] hexToBytes(String hex) {
    if (hex == null || hex.length() % 2 != 0) return null;
    byte[] out = new byte[hex.length() / 2];
    for (int i = 0; i < out.length; i++) {
      int hi = Character.digit(hex.charAt(i * 2), 16);
      int lo = Character.digit(hex.charAt(i * 2 + 1), 16);
      if (hi < 0 || lo < 0) return null;
      out[i] = (byte) ((hi << 4) | lo);
    }
    return out;
  }

  // ===================== 内部数据结构 =====================

  private static class Sub {
    int clear;
    int encrypted;

    Sub(int clear, int encrypted) {
      this.clear = clear;
      this.encrypted = encrypted;
    }
  }

  private static class SencSample {
    byte[] iv;
    List<Sub> subs;

    SencSample(byte[] iv, List<Sub> subs) {
      this.iv = iv;
      this.subs = subs;
    }
  }
}
