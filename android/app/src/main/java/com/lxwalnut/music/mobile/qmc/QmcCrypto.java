package com.lxwalnut.music.mobile.qmc;

import java.nio.charset.Charset;
import java.util.Arrays;

public final class QmcCrypto {
    private QmcCrypto() {}

    public static final int V1_KEY_SIZE = 128;
    public static final int V1_OFFSET_BOUNDARY = 0x7FFF;

    private static final Charset ASCII = Charset.forName("US-ASCII");

    private static final String EKEY_V2_PREFIX = "QQMusic EncV2,Key:";
    private static final String EKEY_V2_PREFIX_B64 = "UVFNdXNpcyBFbmNWMixLZXk6";

    private static final byte[] EKEY_V2_KEY1 = {
        0x33, 0x38, 0x36, 0x5A, 0x4A, 0x59, 0x21, 0x40,
        0x23, 0x2A, 0x24, 0x25, 0x5E, 0x26, 0x29, 0x28,
    };
    private static final byte[] EKEY_V2_KEY2 = {
        0x2A, 0x2A, 0x23, 0x21, 0x28, 0x23, 0x24, 0x25,
        0x26, 0x5E, 0x61, 0x31, 0x63, 0x5A, 0x2C, 0x54,
    };

    private static final byte[] KUWO_DES_KEY = "ylzsxkwm".getBytes(ASCII);
    private static final int[] KUWO_RAW_KEY_LENGTHS = {704, 364};

    public static final class QmcException extends Exception {
        public QmcException(String message) {
            super(message);
        }
    }

    public interface StreamCipher {
        void decrypt(byte[] data, int offset, int length, long absoluteOffset);
    }

    // ------------------------------------------------------------------
    // ------------------------------------------------------------------

    public static StreamCipher createCipherFromEkey(String ekey) throws QmcException {
        byte[] masterKey = deriveMasterKey(ekey);
        if (masterKey.length == 0) throw new QmcException("ekey 解析后密钥为空");
        if (masterKey.length > 4096) throw new QmcException("不支持的密钥长度: " + masterKey.length);
        return createCipher(masterKey);
    }

    public static StreamCipher createCipher(byte[] masterKey) throws QmcException {
        if (masterKey.length == 0) throw new QmcException("密钥为空");
        if (masterKey.length <= 300) return new MapCipher(masterKey);
        return new Rc4Cipher(masterKey);
    }

    public static byte[] deriveMasterKey(String rawEkey) throws QmcException {
        if (rawEkey == null) throw new QmcException("ekey 为空");
        String ekey = rawEkey.trim();
        if (ekey.indexOf(' ') >= 0) ekey = ekey.replace(' ', '+');
        if (ekey.isEmpty()) throw new QmcException("ekey 为空");

        if (ekey.startsWith(EKEY_V2_PREFIX_B64)) {
            byte[] master = deriveQqMasterKey(ekey);
            if (master != null) return master;
        }
        if (ekey.startsWith(EKEY_V2_PREFIX)) {
            byte[] payload = base64Decode(ekey.substring(EKEY_V2_PREFIX.length()));
            byte[] master = payload == null ? null : decryptV2AndV1(payload);
            if (isPlausibleMasterKey(master)) return master;
        }

        byte[] decoded = base64Decode(ekey);

        if (decoded != null && decoded.length >= 16 && decoded.length % 8 == 0) {
            byte[] master = tryDeriveKuwoMasterKey(decoded);
            if (isPlausibleMasterKey(master)) return master;
        }

        // 3) QQ V1 / V2
        byte[] master = deriveQqMasterKey(ekey);
        if (isPlausibleMasterKey(master)) return master;

        if (decoded != null && decoded.length >= 64) return decoded;

        throw new QmcException("无法解析 ekey");
    }

    private static boolean isPlausibleMasterKey(byte[] key) {
        return key != null && key.length >= 64 && key.length <= 4096;
    }

    private static byte[] tryDeriveKuwoMasterKey(byte[] decodedEkey) {
        try {
            byte[] plain = KuwoDes.crypt(decodedEkey, 1, KUWO_DES_KEY);
            int end = plain.length;
            while (end > 0 && plain[end - 1] == 0) end--;
            if (end == 0) return null;

            for (int len : KUWO_RAW_KEY_LENGTHS) {
                if (end < len) continue;
                byte[] tail = Arrays.copyOfRange(plain, end - len, end);
                byte[] raw = base64Decode(new String(tail, ASCII));
                if (raw == null || raw.length < 16) continue;
                byte[] master = deriveQqMasterKeyFromDecoded(raw);
                if (isPlausibleMasterKey(master)) return master;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static byte[] deriveQqMasterKey(String ekey) {
        if (ekey.startsWith(EKEY_V2_PREFIX_B64)) {
            byte[] payload = base64Decode(ekey.substring(EKEY_V2_PREFIX_B64.length()));
            if (payload != null) {
                byte[] master = decryptV2AndV1(payload);
                if (master != null) return master;
            }
        }

        byte[] decoded = base64Decode(ekey);
        if (decoded == null) return null;

        if (startsWith(decoded, EKEY_V2_PREFIX.getBytes(ASCII))) {
            byte[] payload = Arrays.copyOfRange(decoded, EKEY_V2_PREFIX.length(), decoded.length);
            byte[] master = decryptV2AndV1(payload);
            if (master != null) return master;
        }

        return deriveQqMasterKeyFromDecoded(decoded);
    }

    private static byte[] decryptV2AndV1(byte[] payload) {
        try {
            byte[] first = TencentTea.decrypt(payload, EKEY_V2_KEY1);
            byte[] second = TencentTea.decrypt(first, EKEY_V2_KEY2);
            int end = 0;
            while (end < second.length && second[end] != 0) end++;
            if (end == 0) return null;
            byte[] trimmed = Arrays.copyOfRange(second, 0, end);
            byte[] decoded = base64Decode(new String(trimmed, ASCII));
            byte[] inner = decoded != null ? decoded : trimmed;
            return deriveQqMasterKeyFromDecoded(inner);
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] deriveQqMasterKeyFromDecoded(byte[] decoded) {
        if (decoded == null || decoded.length < 16) return null;
        try {
            byte[] simpleKey = makeSimpleKey(106, 8);
            byte[] teaKey = new byte[16];
            for (int i = 0; i < 8; i++) {
                teaKey[i * 2] = simpleKey[i];
                teaKey[i * 2 + 1] = decoded[i];
            }
            byte[] plain = TencentTea.decrypt(
                    Arrays.copyOfRange(decoded, 8, decoded.length), teaKey);
            byte[] master = new byte[8 + plain.length];
            System.arraycopy(decoded, 0, master, 0, 8);
            System.arraycopy(plain, 0, master, 8, plain.length);
            return master;
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] makeSimpleKey(int salt, int length) {
        byte[] key = new byte[length];
        for (int i = 0; i < length; i++) {
            double tmp = Math.tan(salt + i * 0.1);
            key[i] = (byte) ((int) (Math.abs(tmp) * 100.0) & 0xFF);
        }
        return key;
    }

    // ------------------------------------------------------------------
    // ------------------------------------------------------------------

    static final class MapCipher implements StreamCipher {
        private final byte[] key;

        MapCipher(byte[] masterKey) {
            this.key = compressKey(masterKey);
        }

        @Override
        public void decrypt(byte[] data, int offset, int length, long absoluteOffset) {
            transform(data, offset, length, absoluteOffset, key);
        }
    }

    static byte[] compressKey(byte[] longKey) {
        int n = longKey.length;
        byte[] result = new byte[V1_KEY_SIZE];
        for (int i = 0; i < V1_KEY_SIZE; i++) {
            int idx = (i * i + 71214) % n;
            int v = longKey[idx] & 0xFF;
            int shift = (idx + 4) % 8;
            result[i] = (byte) (((v << shift) | (v >> shift)) & 0xFF);
        }
        return result;
    }

    static void transform(byte[] data, int start, int length, long offset, byte[] key) {
        int i = 0;
        long pos = offset;
        while (i < length) {
            long take;
            int phase;
            if (pos <= V1_OFFSET_BOUNDARY) {
                take = Math.min(0x8000L - pos, length - i);
                phase = (int) (pos % V1_KEY_SIZE);
            } else {
                long r = pos % V1_OFFSET_BOUNDARY;
                take = Math.min(V1_OFFSET_BOUNDARY - r, length - i);
                phase = (int) (r % V1_KEY_SIZE);
            }
            int n = (int) take;
            for (int k = 0; k < n; k++) {
                data[start + i + k] ^= key[(phase + k) % V1_KEY_SIZE];
            }
            i += n;
            pos += n;
        }
    }

    // ------------------------------------------------------------------
    // ------------------------------------------------------------------

    static final class Rc4Cipher implements StreamCipher {
        private static final int FIRST_SEGMENT_SIZE = 0x80;
        private static final int OTHER_SEGMENT_SIZE = 0x1400;
        private static final int STREAM_CACHE_SIZE = OTHER_SEGMENT_SIZE + 512;

        private final byte[] key;
        private final int n;
        private final double hash;
        private final byte[] keyStream;

        Rc4Cipher(byte[] masterKey) {
            this.key = masterKey;
            this.n = masterKey.length;
            this.hash = hash(masterKey);
            this.keyStream = generateKeyStream(masterKey);
        }

        @Override
        public void decrypt(byte[] data, int base, int length, long absoluteOffset) {
            int start = base;
            long pos = absoluteOffset;
            int end = base + length;

            if (pos < FIRST_SEGMENT_SIZE) {
                int take = (int) Math.min(FIRST_SEGMENT_SIZE - pos, end - start);
                processFirstSegment(data, start, take, pos);
                start += take;
                pos += take;
            }
            if (pos % OTHER_SEGMENT_SIZE != 0) {
                int take = (int) Math.min(OTHER_SEGMENT_SIZE - (pos % OTHER_SEGMENT_SIZE), end - start);
                processOtherSegment(data, start, take, pos);
                start += take;
                pos += take;
            }
            while (start < end) {
                int take = Math.min(OTHER_SEGMENT_SIZE, end - start);
                processOtherSegment(data, start, take, pos);
                start += take;
                pos += take;
            }
        }

        private void processFirstSegment(byte[] buf, int start, int length, long offset) {
            for (int j = 0; j < length; j++) {
                long o = offset + j;
                int seed = key[(int) (o % n)] & 0xFF;
                long idx = segmentKey(o, seed, hash) % n;
                if (idx < 0) idx += n;
                buf[start + j] ^= key[(int) idx];
            }
        }

        private void processOtherSegment(byte[] buf, int start, int length, long offset) {
            long segId = offset / OTHER_SEGMENT_SIZE;
            int blockOff = (int) (offset % OTHER_SEGMENT_SIZE);
            int seed = key[(int) (segId % n)] & 0xFF;
            long skip = segmentKey(segId, seed, hash) & 0x1FF;
            int base = (int) skip + blockOff;
            for (int j = 0; j < length; j++) {
                buf[start + j] ^= keyStream[base + j];
            }
        }

        private byte[] generateKeyStream(byte[] key) {
            int size = key.length;
            int[] state = new int[size];
            for (int i = 0; i < size; i++) state[i] = i & 0xFF;

            int j = 0;
            for (int i = 0; i < size; i++) {
                j = (j + state[i] + (key[i] & 0xFF)) % size;
                int tmp = state[i];
                state[i] = state[j];
                state[j] = tmp;
            }

            int si = 0;
            int sj = 0;
            byte[] out = new byte[STREAM_CACHE_SIZE];
            for (int k = 0; k < STREAM_CACHE_SIZE; k++) {
                si = (si + 1) % size;
                sj = (sj + state[si]) % size;
                int tmp = state[si];
                state[si] = state[sj];
                state[sj] = tmp;
                out[k] = (byte) state[(state[si] + state[sj]) % size];
            }
            return out;
        }

        private static double hash(byte[] key) {
            long h = 1;
            for (byte b : key) {
                int v = b & 0xFF;
                if (v == 0) continue;
                long next = (h * v) & 0xFFFFFFFFL;
                if (next == 0 || next <= h) break;
                h = next;
            }
            return (double) h;
        }

        private static long segmentKey(long id, int seed, double hash) {
            if (seed == 0) return 0;
            double denom = (double) ((id + 1) * (long) seed);
            return (long) (hash / denom * 100.0);
        }
    }

    // ------------------------------------------------------------------
    // ------------------------------------------------------------------

    private static boolean startsWith(byte[] data, byte[] prefix) {
        if (data.length < prefix.length) return false;
        for (int i = 0; i < prefix.length; i++) {
            if (data[i] != prefix[i]) return false;
        }
        return true;
    }

    public static byte[] base64Decode(String text) {
        if (text == null) return null;
        int len = text.length();
        byte[] out = new byte[len * 3 / 4 + 4];
        int pos = 0;
        int buf = 0;
        int bits = 0;
        for (int i = 0; i < len; i++) {
            char c = text.charAt(i);
            int v;
            if (c >= 'A' && c <= 'Z') v = c - 'A';
            else if (c >= 'a' && c <= 'z') v = c - 'a' + 26;
            else if (c >= '0' && c <= '9') v = c - '0' + 52;
            else if (c == '+') v = 62;
            else if (c == '/') v = 63;
            else if (c == '=') break;
            else if (c == '\r' || c == '\n' || c == ' ' || c == '\t') continue;
            else return null;

            buf = (buf << 6) | v;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out[pos++] = (byte) ((buf >> bits) & 0xFF);
            }
        }
        if (pos == 0) return null;
        return Arrays.copyOf(out, pos);
    }
}
