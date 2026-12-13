package com.lxwalnut.music.mobile.qmc;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * 汽水 CENC(hi_res/spatial) 流式解密器。
 *
 * 上游是 CENC AES-CTR 加密的 MP4(m4a)：ftyp + moov(含 senc/stsz/stsc/stco 等) + mdat(密文)。
 * 明文与密文 mdat 等长（CTR 流密码），但需要在前面重建一段“干净”的 MP4 header：
 *   - moov 内去掉 senc/saiz/saio/sinf/schi/tenc/schm/frma 等 DRM box
 *   - enca -> mp4a（让元数据写入工具能识别 AudioSampleEntry）
 *   - 重写 stco 的 chunk offset，指向新的 mdat 位置
 *   - moov 与 mdat 之间插入 free box，便于客户端写元数据（Option 7.1）
 *
 * 播放器拿到的是本地代理 URL，Range 请求映射到本类：
 *   [0, headerSize)              -> plaintextHeader（内存）
 *   [headerSize, outputTotalSize)-> 上游 mdat 密文对应区间，边读边 AES-CTR 解密
 *
 * key 为 16 字节 AES-CEK，与 JS resolveKey(spade_a) 的输出字节完全一致。
 */
public final class CencStreamDecoder {

    private static final int FREE_LEN = 512 * 1024;
    private static final String[] ENCRYPTED_BOXES = {
        "senc", "saio", "saiz", "sinf", "schi", "tenc", "schm", "frma"
    };

    /** 每个 sample 的解密信息：mdat 内相对偏移 + 大小 + 16 字节 CTR IV */
    private static final class Sample {
        long mdatRelOffset;
        int size;
        byte[] iv; // 16 bytes
    }

    private static final class Box {
        String type;
        int offset;      // box 起始（size 字段位置）
        int size;
        int dataStart;   // offset + 8
        int dataEnd;     // offset + size
    }

    private final byte[] plaintextHeader;
    private final long mdatPayloadSize;
    private final long headerSize;
    private final long outputTotalSize;
    private final long mdatFileOffset; // 上游 mdat payload 的绝对偏移
    private final List<Sample> samples;
    private final byte[] cek;

    private CencStreamDecoder(byte[] header, long mdatPayloadSize, long mdatFileOffset,
                              List<Sample> samples, byte[] cek) {
        this.plaintextHeader = header;
        this.headerSize = header.length;
        this.mdatPayloadSize = mdatPayloadSize;
        this.mdatFileOffset = mdatFileOffset;
        this.samples = samples;
        this.cek = cek;
        this.outputTotalSize = this.headerSize + mdatPayloadSize;
    }

    public long headerSize() { return headerSize; }
    public long mdatPayloadSize() { return mdatPayloadSize; }
    public long mdatFileOffset() { return mdatFileOffset; }
    public long outputTotalSize() { return outputTotalSize; }
    public byte[] header() { return plaintextHeader; }
    public String contentType() { return "audio/mp4"; }

    /**
     * 从上游探测 ftyp/moov/mdat 布局并构建解密器。
     * 用最多两次 Range 请求：先取头部若干字节探测 box 布局，再按需补齐 moov。
     */
    public static CencStreamDecoder create(String url, Map<String, String> headers,
                                            byte[] cek, RangeFetcher fetcher) throws IOException {
        final int PROBE = 256 * 1024;
        byte[] head = fetcher.fetch(url, headers, 0, PROBE - 1);
        long total = fetcher.totalSize();
        if (total <= 0) total = head.length;

        Box ftyp = null, moov = null, mdat = null;
        long mdatPayloadOffset = -1, mdatPayloadSize = -1;
        long offset = 0;
        int guard = 0;
        byte[] usable = head;
        while (offset + 8 <= total && guard++ < 4096) {
            byte[] hdr = bytesAt(head, fetcher, url, headers, offset, 16);
            Box b = parseBoxHeader(hdr, total - offset);
            if (b == null) throw new IOException("invalid MP4 box at " + offset);
            // parseBoxHeader 收到的 hdr 从 offset 开始，需将 box 偏移换算到 head 绝对坐标
            b.offset = (int) offset;
            b.dataStart = (int) offset + b.dataStart;
            b.dataEnd = (int) offset + b.size;
            if ("ftyp".equals(b.type)) ftyp = b;
            else if ("moov".equals(b.type)) {
                byte[] moovBytes = bytesAt(head, fetcher, url, headers, offset, b.size);
                moov = b;
                usable = ensureCapacity(head, (int) (offset + b.size));
                System.arraycopy(moovBytes, 0, usable, (int) offset, b.size);
                head = usable;
            } else if ("mdat".equals(b.type)) {
                mdat = b;
                mdatPayloadOffset = offset + 8;
                mdatPayloadSize = b.size - 8;
            }
            if (ftyp != null && moov != null && mdatPayloadOffset >= 0) break;
            offset += b.size;
        }
        if (ftyp == null || moov == null || mdatPayloadOffset < 0) {
            throw new IOException("failed to locate ftyp/moov/mdat");
        }

        byte[] moovBytes = Arrays.copyOfRange(head, moov.offset, moov.dataEnd);
        ParsedInfo info = parseSamples(moovBytes, mdatPayloadOffset);
        // 与 JS 版一致：先算一次 base=0 的 chunk offsets，再构建 dummy moov 测量长度
        info.recomputeChunkOffsets(0);
        byte[] dummyMoov = buildCleanMoov(moovBytes, info, mdatPayloadOffset);

        // 计算新的 mdat 起始：ftyp.size + dummyMoov(完整box) + FREE_LEN + mdat header(8)
        // JS: ftyp.size + dummyMoov(body) + 16 + FREE_LEN，两者等价
        int newMdatOffset = ftyp.size + dummyMoov.length + FREE_LEN + 8;
        info.recomputeChunkOffsets(newMdatOffset);
        byte[] rewrittenMoov = buildCleanMoov(moovBytes, info, mdatPayloadOffset);

        byte[] ftypBytes = Arrays.copyOfRange(head, ftyp.offset, ftyp.dataEnd);
        ByteArrayOutputStream headerOut = new ByteArrayOutputStream();
        headerOut.write(ftypBytes);
        // rewrittenMoov 已是完整 box（含 8 字节 size/type），直接写入，勿再包一层
        headerOut.write(rewrittenMoov, 0, rewrittenMoov.length);
        writeBox(headerOut, "free", new byte[FREE_LEN - 8]);
        headerOut.write(intBytes((int) (mdatPayloadSize + 8)));
        headerOut.write("mdat".getBytes(StandardCharsets.US_ASCII));

        return new CencStreamDecoder(headerOut.toByteArray(), mdatPayloadSize,
                mdatPayloadOffset, info.samples, cek);
    }

    /** Range 拉取器：由中继服务器提供，totalSize() 返回上游总大小 */
    public interface RangeFetcher {
        byte[] fetch(String url, Map<String, String> headers, long start, long end) throws IOException;
        long totalSize();
    }

    // ---------- MP4 解析 ----------

    private static final class ParsedInfo {
        int[] sizes;
        byte[][] ivs;
        int stszDataStart;
        int stscDataStart;
        int stcoDataStart;
        int stcoHeaderLen;
        int chunkCount;
        int[] stscFirstChunk;
        int[] stscPerChunk;
        List<Sample> samples;
        long mdatPayloadOffset;

        void recomputeChunkOffsets(long base) {
            long cur = base;
            int si = 0;
            for (int ci = 1; ci <= chunkCount; ci++) {
                int spc = 0;
                for (int ei = 0; ei < stscFirstChunk.length; ei++) {
                    int fc = stscFirstChunk[ei];
                    int next = ei + 1 < stscFirstChunk.length ? stscFirstChunk[ei + 1] : -1;
                    if (ci >= fc && (next < 0 || ci < next)) { spc = stscPerChunk[ei]; break; }
                }
                for (int k = 0; k < spc; k++) {
                    if (si < sizes.length) cur += sizes[si];
                    si++;
                }
            }
            // chunkOffsets[i] = base + sum of samples in chunks 1..i
            // 上面循环把 cur 累加到“chunk i 结束”，需要回退得到每个 chunk 起点
            long[] offsets = new long[chunkCount];
            cur = base;
            si = 0;
            for (int ci = 1; ci <= chunkCount; ci++) {
                offsets[ci - 1] = cur;
                int spc = 0;
                for (int ei = 0; ei < stscFirstChunk.length; ei++) {
                    int fc = stscFirstChunk[ei];
                    int next = ei + 1 < stscFirstChunk.length ? stscFirstChunk[ei + 1] : -1;
                    if (ci >= fc && (next < 0 || ci < next)) { spc = stscPerChunk[ei]; break; }
                }
                for (int k = 0; k < spc; k++) {
                    if (si < sizes.length) cur += sizes[si];
                    si++;
                }
            }
            chunkOffsets = offsets;
        }
        long[] chunkOffsets;
    }

    private static ParsedInfo parseSamples(byte[] moov, long mdatPayloadOffset) throws IOException {
        Box stsz = findBox(moov, "stsz");
        Box senc = findBox(moov, "senc");
        Box stsc = findBox(moov, "stsc");
        Box stco = findBox(moov, "stco");
        if (stsz == null || senc == null || stsc == null || stco == null) {
            throw new IOException("missing stsz/senc/stsc/stco in moov");
        }
        ParsedInfo info = new ParsedInfo();
        info.mdatPayloadOffset = mdatPayloadOffset;

        int uniform = u32(moov, stsz.dataStart + 4);
        int count = u32(moov, stsz.dataStart + 8);
        int[] sizes = new int[count];
        if (uniform != 0) {
            Arrays.fill(sizes, uniform);
        } else {
            for (int i = 0; i < count; i++) sizes[i] = u32(moov, stsz.dataStart + 12 + i * 4);
        }
        info.sizes = sizes;

        int ivCount = u32(moov, senc.dataStart + 4);
        byte[][] ivs = new byte[count][];
        for (int i = 0; i < ivCount && i < count; i++) {
            int off = senc.dataStart + 8 + i * 8;
            byte[] iv = new byte[16];
            System.arraycopy(moov, off, iv, 0, 8); // 8 字节 IV 零扩展
            ivs[i] = iv;
        }
        info.ivs = ivs;

        int entryCount = u32(moov, stsc.dataStart + 4);
        int[] fc = new int[entryCount];
        int[] spc = new int[entryCount];
        for (int i = 0; i < entryCount; i++) {
            int b = stsc.dataStart + 8 + i * 12;
            fc[i] = u32(moov, b);
            spc[i] = u32(moov, b + 4);
        }
        info.stscFirstChunk = fc;
        info.stscPerChunk = spc;
        info.chunkCount = u32(moov, stco.dataStart + 4);

        long run = 0;
        List<Sample> samples = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            Sample s = new Sample();
            s.size = sizes[i];
            s.mdatRelOffset = run;
            s.iv = ivs[i] != null ? ivs[i] : new byte[16];
            run += s.size;
            samples.add(s);
        }
        info.samples = samples;
        info.stszDataStart = stsz.dataStart;
        info.stscDataStart = stsc.dataStart;
        info.stcoDataStart = stco.dataStart;
        info.stcoHeaderLen = 8;
        // 与 JS 版一致：初次 buildCleanMoov（dummy）用空 offsets 测量 moov 长度
        info.chunkOffsets = new long[0];
        return info;
    }

    /**
     * 重写 moov：删除 DRM box、enca->mp4a、替换 stco。
     * CHILD_START 对齐 JS 版：stsd/enca/mp4a 的固定头长度。
     */
    private static byte[] buildCleanMoov(byte[] moov, ParsedInfo info, long mdatPayloadOffset) throws IOException {
        return processBox(moov, 0, moov.length, "moov", info);
    }

    /** 返回重写后的完整 box 字节（含 8 字节 size/type） */
    private static byte[] processBox(byte[] d, int o, int size, String type, ParsedInfo info) throws IOException {
        int childStart = 8;
        if ("stsd".equals(type)) childStart = 16;
        else if ("enca".equals(type) || "mp4a".equals(type)) childStart = 36;

        ByteArrayOutputStream body = new ByteArrayOutputStream(size);
        // 固定头字段（size/type 之后的 version/flags/entry_count 或 AudioSampleEntry 头）
        body.write(Arrays.copyOfRange(d, o + 8, o + childStart));

        int p = o + childStart;
        int end = o + size;
        while (p < end) {
            if (p + 8 > end) { body.write(Arrays.copyOfRange(d, p, end)); break; }
            int sz = u32(d, p);
            String t = strAt(d, p + 4, p + 8);
            if (sz < 8 || p + sz > end) { body.write(Arrays.copyOfRange(d, p, end)); break; }
            if (isEncryptedBox(t)) { p += sz; continue; }
            if ("stco".equals(t)) {
                ByteArrayOutputStream stcoBody = new ByteArrayOutputStream();
                // stco 的 version/flags(4) + entry_count(4) 就在当前 box 的 dataStart
                stcoBody.write(Arrays.copyOfRange(d, p + 8, p + 16));
                for (long off : info.chunkOffsets) stcoBody.write(intBytes((int) off));
                writeBox(body, "stco", stcoBody.toByteArray());
                p += sz;
                continue;
            }
            if ("enca".equals(t) || "mp4a".equals(t) || isContainer(t)) {
                byte[] child = processBox(d, p, sz, t, info);
                body.write(child, 0, child.length);
                p += sz;
                continue;
            }
            body.write(Arrays.copyOfRange(d, p, p + sz));
            p += sz;
        }

        String outType = "enca".equals(type) ? "mp4a" : type;
        byte[] bodyBytes = body.toByteArray();
        ByteArrayOutputStream box = new ByteArrayOutputStream(bodyBytes.length + 8);
        box.write(intBytes(bodyBytes.length + 8));
        box.write(outType.getBytes(StandardCharsets.US_ASCII));
        box.write(bodyBytes, 0, bodyBytes.length);
        return box.toByteArray();
    }

    // ---------- 解密 ----------

    /**
     * 解密 mdat 相对区间 [mdatRelOffset, +len)，原地写回 buffer[offset..]。
     * 按 sample 分段，每个 sample 用其 IV 独立做 AES-CTR。
     */
    public void decrypt(long mdatRelOffset, byte[] buffer, int offset, int len) {
        if (len <= 0) return;
        long reqStart = mdatRelOffset;
        long reqEnd = mdatRelOffset + len;
        // 二分找第一个 end > reqStart 的 sample
        int lo = 0, hi = samples.size();
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            Sample s = samples.get(mid);
            if (s.mdatRelOffset + s.size <= reqStart) lo = mid + 1;
            else hi = mid;
        }
        SecretKeySpec keySpec = new SecretKeySpec(cek, "AES");
        try {
            for (int i = lo; i < samples.size(); i++) {
                Sample s = samples.get(i);
                if (s.mdatRelOffset >= reqEnd) break;
                long sStart = s.mdatRelOffset;
                long sEnd = sStart + s.size;
                long a = Math.max(reqStart, sStart);
                long b = Math.min(reqEnd, sEnd);
                if (a >= b) continue;
                int withinStart = (int) (a - sStart);
                int decLen = (int) (b - a);
                int bufPos = offset + (int) (a - reqStart);
                ctrXor(keySpec, s.iv, withinStart, buffer, bufPos, decLen);
            }
        } catch (Exception e) {
            throw new RuntimeException("AES-CTR decrypt failed", e);
        }
    }

    private static void ctrXor(SecretKeySpec key, byte[] iv, int ksOffset,
                               byte[] buf, int bufPos, int len) throws Exception {
        if (len <= 0) return;
        int blockIdx = ksOffset / 16;
        int intra = ksOffset % 16;
        byte[] counter = Arrays.copyOf(iv, 16);
        incrCounter(counter, blockIdx);
        Cipher cipher = Cipher.getInstance("AES/ECB/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] ks = new byte[16];
        cipher.doFinal(counter, 0, 16, ks, 0); // 先生成起始 block（对应 blockIdx）
        int ksPos = intra;
        for (int i = 0; i < len; i++) {
            if (ksPos == 16) {
                incrCounter(counter, 1);
                cipher.doFinal(counter, 0, 16, ks, 0);
                ksPos = 0;
            }
            buf[bufPos + i] ^= ks[ksPos++];
        }
    }

    private static void incrCounter(byte[] c, long add) {
        int carry = 0;
        for (int i = 15; i >= 0; i--) {
            long sum = (c[i] & 0xffL) + (add & 0xffL) + carry;
            c[i] = (byte) (sum & 0xff);
            carry = (int) (sum >> 8);
            add >>= 8;
            if (add == 0 && carry == 0) break;
        }
    }

    // ---------- 工具 ----------

    private static byte[] bytesAt(byte[] head, RangeFetcher fetcher, String url,
                                  Map<String, String> headers, long offset, int length)
            throws IOException {
        if (offset >= 0 && offset + length <= head.length) {
            return Arrays.copyOfRange(head, (int) offset, (int) offset + length);
        }
        byte[] r = fetcher.fetch(url, headers, offset, offset + length - 1);
        if (r.length < length) throw new IOException("truncated MP4 data at " + offset);
        return r;
    }

    private static byte[] ensureCapacity(byte[] src, int need) {
        if (src.length >= need) return src;
        return Arrays.copyOf(src, Math.max(need, src.length * 2));
    }

    private static Box parseBoxHeader(byte[] b, long remaining) {
        if (b.length < 8) return null;
        long size = u32(b, 0);
        String type = strAt(b, 4, 8);
        int headerSize = 8;
        if (size == 1) {
            if (b.length < 16) return null;
            size = (u32(b, 8) & 0xffffffffL) << 32 | (u32(b, 12) & 0xffffffffL);
            headerSize = 16;
        } else if (size == 0) {
            size = remaining;
        }
        if (size <= 0 || size > remaining) return null;
        Box box = new Box();
        box.type = type;
        box.size = (int) size;
        box.offset = 0;
        box.dataStart = headerSize;
        box.dataEnd = (int) size;
        return box;
    }

    private static Box findBox(byte[] d, String type) {
        return findBox(d, type, 0, d.length);
    }

    private static Box findBox(byte[] d, String type, int start, int end) {
        int pos = start;
        while (pos < end) {
            if (pos + 8 > end) break;
            int sz = u32(d, pos);
            if (sz < 8 || pos + sz > end) break;
            String t = strAt(d, pos + 4, pos + 8);
            if (type.equals(t)) {
                Box b = new Box();
                b.type = t;
                b.offset = pos;
                b.size = sz;
                b.dataStart = pos + 8;
                b.dataEnd = pos + sz;
                return b;
            }
            Box r = findBox(d, type, pos + 8, pos + sz);
            if (r != null) return r;
            pos += sz;
        }
        return null;
    }

    private static boolean isEncryptedBox(String t) {
        for (String s : ENCRYPTED_BOXES) if (s.equals(t)) return true;
        return false;
    }

    private static boolean isContainer(String t) {
        return "moov".equals(t) || "trak".equals(t) || "mdia".equals(t)
                || "minf".equals(t) || "stbl".equals(t) || "stsd".equals(t);
    }

    private static void writeBox(ByteArrayOutputStream out, String type, byte[] body) throws IOException {
        out.write(intBytes(body.length + 8));
        out.write(type.getBytes(StandardCharsets.US_ASCII));
        out.write(body, 0, body.length);
    }

    private static int u32(byte[] d, int o) {
        if (o < 0 || o + 4 > d.length) return 0;
        return ((d[o] & 0xff) << 24) | ((d[o + 1] & 0xff) << 16)
                | ((d[o + 2] & 0xff) << 8) | (d[o + 3] & 0xff);
    }

    private static byte[] intBytes(int v) {
        return new byte[]{(byte) (v >>> 24), (byte) (v >>> 16), (byte) (v >>> 8), (byte) v};
    }

    private static String strAt(byte[] d, int s, int e) {
        byte[] b = Arrays.copyOfRange(d, s, Math.min(e, d.length));
        return new String(b, StandardCharsets.ISO_8859_1);
    }
}
