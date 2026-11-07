package com.lxwalnut.music.mobile.qmc;

import java.util.Arrays;

/**
 * 腾讯改造版 TEA（oi_symmetry_decrypt2 / tc_tea 的 CBC 帧格式）。
 *
 * <p>帧结构：PadLen(1B) + Padding(0~7B) + Salt(2B) + Body(变长) + Zero(7B)。
 * 与标准 TEA 的差异：16 轮、大端、自定义的 CBC 链接方式。
 */
final class TencentTea {
    private TencentTea() {}

    private static final int DELTA = 0x9E3779B9;
    private static final int ROUNDS = 16;
    private static final int SALT_LEN = 2;
    private static final int ZERO_LEN = 7;

    static byte[] decrypt(byte[] input, byte[] key) throws QmcCrypto.QmcException {
        if (key.length != 16) throw new QmcCrypto.QmcException("TEA 密钥长度必须为 16");
        if (input.length % 8 != 0) throw new QmcCrypto.QmcException("TEA 密文长度不是 8 的倍数");
        if (input.length < 16) throw new QmcCrypto.QmcException("TEA 密文过短");

        byte[] dest = new byte[8];
        decryptBlock(dest, input, 0, key);

        int padLen = dest[0] & 0x07;
        int outLen = input.length - 1 - padLen - SALT_LEN - ZERO_LEN;
        if (outLen < 0) throw new QmcCrypto.QmcException("TEA 解密长度异常");

        byte[] out = new byte[outLen];
        byte[] ivPrev = new byte[8];
        byte[] ivCur = Arrays.copyOfRange(input, 0, 8);

        int inPos = 8;
        int destIdx = 1 + padLen;

        // 跳过 Salt
        for (int i = 1; i <= SALT_LEN; ) {
            if (destIdx < 8) {
                destIdx++;
                i++;
            } else {
                // cryptBlock
                System.arraycopy(ivCur, 0, ivPrev, 0, 8);
                ivCur = Arrays.copyOfRange(input, inPos, inPos + 8);
                for (int k = 0; k < 8; k++) dest[k] ^= input[inPos + k];
                decryptBlock(dest, dest, 0, key);
                inPos += 8;
                destIdx = 0;
            }
        }

        int outPos = 0;
        while (outPos < outLen) {
            if (destIdx < 8) {
                out[outPos] = (byte) (dest[destIdx] ^ ivPrev[destIdx]);
                destIdx++;
                outPos++;
            } else {
                System.arraycopy(ivCur, 0, ivPrev, 0, 8);
                ivCur = Arrays.copyOfRange(input, inPos, inPos + 8);
                for (int k = 0; k < 8; k++) dest[k] ^= input[inPos + k];
                decryptBlock(dest, dest, 0, key);
                inPos += 8;
                destIdx = 0;
            }
        }

        // 尾部 7 字节零校验
        for (int i = 1; i <= ZERO_LEN; i++) {
            if (destIdx >= 8) break; // 理论不会发生，防御式处理
            if (dest[destIdx] != ivPrev[destIdx]) {
                throw new QmcCrypto.QmcException("TEA 尾部校验失败");
            }
            destIdx++;
        }
        return out;
    }

    private static void decryptBlock(byte[] dst, byte[] src, int srcOff, byte[] key) {
        int v0 = readIntBE(src, srcOff);
        int v1 = readIntBE(src, srcOff + 4);
        int k0 = readIntBE(key, 0);
        int k1 = readIntBE(key, 4);
        int k2 = readIntBE(key, 8);
        int k3 = readIntBE(key, 12);

        int sum = DELTA * ROUNDS;
        for (int i = 0; i < ROUNDS; i++) {
            v1 -= (((v0 << 4) + k2) ^ (v0 + sum) ^ ((v0 >>> 5) + k3));
            v0 -= (((v1 << 4) + k0) ^ (v1 + sum) ^ ((v1 >>> 5) + k1));
            sum -= DELTA;
        }
        writeIntBE(dst, 0, v0);
        writeIntBE(dst, 4, v1);
    }

    private static int readIntBE(byte[] b, int off) {
        return ((b[off] & 0xFF) << 24)
                | ((b[off + 1] & 0xFF) << 16)
                | ((b[off + 2] & 0xFF) << 8)
                | (b[off + 3] & 0xFF);
    }

    private static void writeIntBE(byte[] b, int off, int v) {
        b[off] = (byte) (v >>> 24);
        b[off + 1] = (byte) (v >>> 16);
        b[off + 2] = (byte) (v >>> 8);
        b[off + 3] = (byte) v;
    }
}
