package com.lxwalnut.music.mobile.qmc;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

/**
 * QMC 本地流式解密模块。
 *
 * <p>JS 侧只需要：start() 拿端口、拼出 http://127.0.0.1:port/qmc/... 给播放器 / 下载器。
 */
public class QmcModule extends ReactContextBaseJavaModule {
    private static final int PROBE_BYTES = 64;

    private QmcRelayServer server;

    public QmcModule(ReactApplicationContext context) {
        super(context);
    }

    @NonNull
    @Override
    public String getName() {
        return "QmcRelay";
    }

    @ReactMethod
    public void start(Promise promise) {
        try {
            if (server == null) server = new QmcRelayServer();
            promise.resolve(server.start());
        } catch (Exception e) {
            promise.reject("QMC_START_FAILED", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void stop(Promise promise) {
        try {
            if (server != null) {
                server.stop();
                server = null;
            }
            promise.resolve(true);
        } catch (Exception e) {
            promise.reject("QMC_STOP_FAILED", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void getPort(Promise promise) {
        promise.resolve(server == null ? -1 : server.getPort());
    }

    /**
     * 诊断接口：解密原文件头部若干字节，判断 ekey 是否真的匹配。
     * 返回 { ok, size, format, headerHex, headerAscii }。
     */
    @ReactMethod
    public void probe(String url, String ekey, Promise promise) {
        HttpURLConnection conn = null;
        try {
            QmcCrypto.StreamCipher cipher = QmcCrypto.createCipherFromEkey(ekey);
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(15_000);
            conn.setReadTimeout(15_000);
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("Accept-Encoding", "identity");
            conn.setRequestProperty("Range", "bytes=0-" + (PROBE_BYTES - 1));

            int code = conn.getResponseCode();
            if (code != 200 && code != 206) {
                promise.reject("QMC_PROBE_HTTP", "origin HTTP " + code);
                return;
            }

            long total = -1;
            String contentRange = conn.getHeaderField("Content-Range");
            if (contentRange != null) {
                int slash = contentRange.lastIndexOf('/');
                if (slash >= 0) {
                    try {
                        total = Long.parseLong(contentRange.substring(slash + 1).trim());
                    } catch (NumberFormatException ignored) {
                    }
                }
            }
            if (total <= 0) {
                String contentLength = conn.getHeaderField("Content-Length");
                if (contentLength != null) {
                    try {
                        total = Long.parseLong(contentLength.trim());
                    } catch (NumberFormatException ignored) {
                    }
                }
            }

            byte[] buffer = new byte[PROBE_BYTES];
            int read = 0;
            InputStream in = conn.getInputStream();
            try {
                while (read < buffer.length) {
                    int n = in.read(buffer, read, buffer.length - read);
                    if (n <= 0) break;
                    read += n;
                }
            } finally {
                in.close();
            }

            cipher.decrypt(buffer, 0, read, 0);

            StringBuilder hex = new StringBuilder(read * 2);
            StringBuilder ascii = new StringBuilder(read);
            for (int i = 0; i < read; i++) {
                int value = buffer[i] & 0xFF;
                hex.append(String.format(Locale.US, "%02x", value));
                ascii.append(value >= 32 && value < 127 ? (char) value : '.');
            }

            WritableMap result = Arguments.createMap();
            result.putBoolean("ok", true);
            result.putDouble("size", total);
            result.putString("format", detectFormat(buffer, read));
            result.putString("headerHex", hex.toString());
            result.putString("headerAscii", ascii.toString());
            promise.resolve(result);
        } catch (QmcCrypto.QmcException e) {
            promise.reject("QMC_BAD_EKEY", e.getMessage(), e);
        } catch (Exception e) {
            promise.reject("QMC_PROBE_FAILED", e.getMessage(), e);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String detectFormat(byte[] data, int length) {
        if (length >= 4 && data[0] == 'f' && data[1] == 'L' && data[2] == 'a' && data[3] == 'C') {
            return "flac";
        }
        if (length >= 4 && data[0] == 'O' && data[1] == 'g' && data[2] == 'g' && data[3] == 'S') {
            return "ogg";
        }
        if (length >= 3 && data[0] == 'I' && data[1] == 'D' && data[2] == '3') {
            return "mp3";
        }
        if (length >= 8 && data[4] == 'f' && data[5] == 't' && data[6] == 'y' && data[7] == 'p') {
            return "m4a";
        }
        if (length >= 2 && data[0] == 0xFF && (data[1] & 0xF0) == 0xF0) {
            return "aac";
        }
        if (length >= 4 && data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F') {
            return "wav";
        }
        return "unknown";
    }
}
