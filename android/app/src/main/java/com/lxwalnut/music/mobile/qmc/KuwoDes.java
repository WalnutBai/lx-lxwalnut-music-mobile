package com.lxwalnut.music.mobile.qmc;

/**
 * 酷我 ekey 外层的自定义 DES-ECB 变体。
 *
 * <p>注意：这是「小端位编号」的非标准 DES（位序与标准 DES 相反），
 * 不能用 JCE 的标准 DES 替代。实现与 nonebot-plugin-kuwo / unlock-music 的
 * 酷我实现逐字节一致。
 */
final class KuwoDes {
    private KuwoDes() {}

    private static final int[] E = {
        31, 0, 1, 2, 3, 4, -1, -1, 3, 4, 5, 6, 7, 8, -1, -1,
        7, 8, 9, 10, 11, 12, -1, -1, 11, 12, 13, 14, 15, 16, -1, -1,
        15, 16, 17, 18, 19, 20, -1, -1, 19, 20, 21, 22, 23, 24, -1, -1,
        23, 24, 25, 26, 27, 28, -1, -1, 27, 28, 29, 30, 31, 30, -1, -1
    };

    private static final int[] IP = {
        57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
        61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
        56, 48, 40, 32, 24, 16, 8, 0, 58, 50, 42, 34, 26, 18, 10, 2,
        60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6
    };

    private static final int[] IP1 = {
        39, 7, 47, 15, 55, 23, 63, 31, 38, 6, 46, 14, 54, 22, 62, 30,
        37, 5, 45, 13, 53, 21, 61, 29, 36, 4, 44, 12, 52, 20, 60, 28,
        35, 3, 43, 11, 51, 19, 59, 27, 34, 2, 42, 10, 50, 18, 58, 26,
        33, 1, 41, 9, 49, 17, 57, 25, 32, 0, 40, 8, 48, 16, 56, 24
    };

    private static final int[] LS = {
        1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1
    };

    private static final long[] LS_MASK = {0L, 0x100001L, 0x300003L};

    private static final int[] P = {
        15, 6, 19, 20, 28, 11, 27, 16, 0, 14, 22, 25, 4, 17, 30, 9,
        1, 7, 23, 13, 31, 26, 2, 8, 18, 12, 29, 5, 21, 10, 3, 24
    };

    private static final int[] PC1 = {
        56, 48, 40, 32, 24, 16, 8, 0, 57, 49, 41, 33, 25, 17, 9, 1,
        58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 62, 54, 46, 38,
        30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 60, 52, 44, 36,
        28, 20, 12, 4, 27, 19, 11, 3
    };

    private static final int[] PC2 = {
        13, 16, 10, 23, 0, 4, -1, -1, 2, 27, 14, 5, 20, 9, -1, -1,
        22, 18, 11, 3, 25, 7, -1, -1, 15, 6, 26, 19, 12, 1, -1, -1,
        40, 51, 30, 36, 46, 54, -1, -1, 29, 39, 50, 44, 32, 47, -1, -1,
        43, 48, 38, 55, 33, 52, -1, -1, 45, 41, 49, 35, 28, 31, -1, -1
    };

    private static final int[][] MATRIX_NS_BOX = {
        {14, 4, 3, 15, 2, 13, 5, 3, 13, 14, 6, 9, 11, 2, 0, 5, 4, 1, 10, 12, 15, 6, 9, 10, 1, 8, 12, 7, 8, 11, 7, 0, 0, 15, 10, 5, 14, 4, 9, 10, 7, 8, 12, 3, 13, 1, 3, 6, 15, 12, 6, 11, 2, 9, 5, 0, 4, 2, 11, 14, 1, 7, 8, 13},
        {15, 0, 9, 5, 6, 10, 12, 9, 8, 7, 2, 12, 3, 13, 5, 2, 1, 14, 7, 8, 11, 4, 0, 3, 14, 11, 13, 6, 4, 1, 10, 15, 3, 13, 12, 11, 15, 3, 6, 0, 4, 10, 1, 7, 8, 4, 11, 14, 13, 8, 0, 6, 2, 15, 9, 5, 7, 1, 10, 12, 14, 2, 5, 9},
        {10, 13, 1, 11, 6, 8, 11, 5, 9, 4, 12, 2, 15, 3, 2, 14, 0, 6, 13, 1, 3, 15, 4, 10, 14, 9, 7, 12, 5, 0, 8, 7, 13, 1, 2, 4, 3, 6, 12, 11, 0, 13, 5, 14, 6, 8, 15, 2, 7, 10, 8, 15, 4, 9, 11, 5, 9, 0, 14, 3, 10, 7, 1, 12},
        {7, 10, 1, 15, 0, 12, 11, 5, 14, 9, 8, 3, 9, 7, 4, 8, 13, 6, 2, 1, 6, 11, 12, 2, 3, 0, 5, 14, 10, 13, 15, 4, 13, 3, 4, 9, 6, 10, 1, 12, 11, 0, 2, 5, 0, 13, 14, 2, 8, 15, 7, 4, 15, 1, 10, 7, 5, 6, 12, 11, 3, 8, 9, 14},
        {2, 4, 8, 15, 7, 10, 13, 6, 4, 1, 3, 12, 11, 7, 14, 0, 12, 2, 5, 9, 10, 13, 0, 3, 1, 11, 15, 5, 6, 8, 9, 14, 14, 11, 5, 6, 4, 1, 3, 10, 2, 12, 15, 0, 13, 2, 8, 5, 11, 8, 0, 15, 7, 14, 9, 4, 12, 7, 10, 9, 1, 13, 6, 3},
        {12, 9, 0, 7, 9, 2, 14, 1, 10, 15, 3, 4, 6, 12, 5, 11, 1, 14, 13, 0, 2, 8, 7, 13, 15, 5, 4, 10, 8, 3, 11, 6, 10, 4, 6, 11, 7, 9, 0, 6, 4, 2, 13, 1, 9, 15, 3, 8, 15, 3, 1, 14, 12, 5, 11, 0, 2, 12, 14, 7, 5, 10, 8, 13},
        {4, 1, 3, 10, 15, 12, 5, 0, 2, 11, 9, 6, 8, 7, 6, 9, 11, 4, 12, 15, 0, 3, 10, 5, 14, 13, 7, 8, 13, 14, 1, 2, 13, 6, 14, 9, 4, 1, 2, 14, 11, 13, 5, 0, 1, 10, 8, 3, 0, 11, 3, 5, 9, 4, 15, 2, 7, 8, 12, 15, 10, 7, 6, 12},
        {13, 7, 10, 0, 6, 9, 5, 15, 8, 4, 3, 10, 11, 14, 12, 5, 2, 11, 9, 6, 15, 12, 0, 3, 4, 1, 14, 13, 1, 2, 7, 8, 1, 2, 12, 15, 10, 4, 0, 3, 13, 14, 6, 9, 7, 8, 9, 6, 15, 1, 5, 12, 3, 10, 14, 5, 8, 7, 11, 0, 4, 13, 2, 11},
    };

    private static long bitTransform(int[] arr, int n, long value) {
        long transformed = 0L;
        for (int index = 0; index < n; index++) {
            int bitIndex = arr[index];
            if (bitIndex >= 0 && ((value >>> bitIndex) & 1L) != 0) {
                transformed |= (1L << index);
            }
        }
        return transformed;
    }

    private static long des64(long[] roundKeys, long value) {
        long output = bitTransform(IP, 64, value);
        long[] source = {output & 0xFFFFFFFFL, (output >>> 32) & 0xFFFFFFFFL};
        int[] partial = new int[8];

        for (long roundKey : roundKeys) {
            long right = bitTransform(E, 64, source[1]) ^ roundKey;
            for (int i = 0; i < 8; i++) {
                partial[i] = (int) ((right >>> (i * 8)) & 0xFF);
            }
            long sOut = 0L;
            for (int boxIndex = 7; boxIndex >= 0; boxIndex--) {
                sOut <<= 4;
                sOut |= MATRIX_NS_BOX[boxIndex][partial[boxIndex]];
            }
            right = bitTransform(P, 32, sOut);
            long left = source[0];
            source[0] = source[1];
            source[1] = (left ^ right) & 0xFFFFFFFFL;
        }

        long tmp = source[0];
        source[0] = source[1];
        source[1] = tmp;

        long merged = ((source[1] << 32) & 0xFFFFFFFF00000000L) | (source[0] & 0xFFFFFFFFL);
        return bitTransform(IP1, 64, merged);
    }

    private static long[] subKeys(long value, int mode) {
        long[] keySchedule = new long[16];
        long transformed = bitTransform(PC1, 56, value);
        for (int i = 0; i < 16; i++) {
            int shift = LS[i];
            long mask = LS_MASK[LS[i]];
            transformed = ((transformed & mask) << (28 - shift)) | ((transformed & ~mask) >>> shift);
            keySchedule[i] = bitTransform(PC2, 64, transformed);
        }
        if (mode == 1) {
            for (int i = 0, j = 15; i < j; i++, j--) {
                long t = keySchedule[i];
                keySchedule[i] = keySchedule[j];
                keySchedule[j] = t;
            }
        }
        return keySchedule;
    }

    /**
     * @param mode 0=加密（补零），1=解密（要求长度为 8 的倍数）
     */
    static byte[] crypt(byte[] message, int mode, byte[] key) {
        byte[] input;
        if (mode == 0) {
            int padding = (8 - message.length % 8) % 8;
            input = new byte[message.length + padding];
            System.arraycopy(message, 0, input, 0, message.length);
        } else {
            if (message.length % 8 != 0) throw new IllegalArgumentException("DES 输入长度不是 8 的倍数");
            input = message;
        }

        long keyBlock = 0L;
        for (int i = 0; i < key.length; i++) {
            keyBlock |= (long) (key[i] & 0xFF) << (i * 8);
        }
        long[] schedule = subKeys(keyBlock, mode);

        byte[] result = new byte[input.length];
        for (int i = 0; i < input.length; i += 8) {
            long block = 0L;
            for (int j = 0; j < 8; j++) {
                block |= (long) (input[i + j] & 0xFF) << (j * 8);
            }
            long encrypted = des64(schedule, block);
            for (int j = 0; j < 8; j++) {
                result[i + j] = (byte) ((encrypted >>> (j * 8)) & 0xFF);
            }
        }
        return result;
    }
}
