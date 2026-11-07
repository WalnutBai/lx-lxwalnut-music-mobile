package com.lxwalnut.music.mobile.qmc;

import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * QMC 本地流式中继。
 *
 * <p>播放器 / 下载器访问：
 * {@code http://127.0.0.1:<port>/qmc/audio.<真实扩展名>?url=<密文地址>&ekey=<密钥>&fmt=<加密格式>}
 *
 * <p>服务按 HTTP Range 回源，边下边解，支持任意位置拖动和并发 Range。
 * 磁盘上不会落加密文件，也不会落明文文件。
 *
 * <p>只依赖 java.*，同一份实现既能在 Android 跑，也能在桌面 JVM 做端到端测试。
 */
public final class QmcRelayServer {
    public static final String PATH_PREFIX = "/qmc/";

    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 30_000;
    private static final int MAX_HEAD_BYTES = 32 * 1024;
    private static final int BUFFER_SIZE = 128 * 1024;
    private static final int MAX_TRACKS = 32;
    private static final int MAX_WORKERS = 16;

    private ServerSocket serverSocket;
    private volatile boolean running;
    private volatile int port = -1;
    private ThreadPoolExecutor executor;

    /** 同一首歌（同一密文地址 + 同一 ekey）只解析一次 ekey、只探测一次大小。 */
    private final Map<String, Track> tracks = Collections.synchronizedMap(
            new LinkedHashMap<String, Track>(16, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, Track> eldest) {
                    return size() > MAX_TRACKS;
                }
            });

    public synchronized int start() throws IOException {
        if (running) return port;

        ServerSocket socket = new ServerSocket();
        socket.setReuseAddress(true);
        socket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0));

        executor = new ThreadPoolExecutor(
                MAX_WORKERS, MAX_WORKERS, 60L, TimeUnit.SECONDS,
                new ArrayBlockingQueue<Runnable>(64),
                runnable -> {
                    Thread thread = new Thread(runnable, "qmc-relay-worker");
                    thread.setDaemon(true);
                    return thread;
                },
                new ThreadPoolExecutor.AbortPolicy());

        serverSocket = socket;
        port = socket.getLocalPort();
        running = true;

        Thread acceptThread = new Thread(this::acceptLoop, "qmc-relay-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return port;
    }

    public int getPort() {
        return port;
    }

    public synchronized void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
        }
        serverSocket = null;
        port = -1;
        tracks.clear();
        if (executor != null) {
            executor.shutdownNow();
            executor = null;
        }
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket client = serverSocket.accept();
                client.setTcpNoDelay(true);
                ThreadPoolExecutor pool = executor;
                if (pool == null) {
                    client.close();
                    continue;
                }
                try {
                    pool.execute(() -> handleClient(client));
                } catch (Exception rejected) {
                    try {
                        client.close();
                    } catch (IOException ignored) {
                    }
                }
            } catch (IOException e) {
                if (running) System.err.println("[QmcRelay] accept error: " + e.getMessage());
            }
        }
    }

    private void handleClient(Socket client) {
        boolean headersSent = false;
        try {
            client.setSoTimeout(READ_TIMEOUT_MS);
            InputStream in = client.getInputStream();
            OutputStream rawOut = client.getOutputStream();
            OutputStream out = new BufferedOutputStream(rawOut, 32 * 1024);

            String head = readHead(in);
            if (head == null) return;

            String[] lines = head.split("\r\n");
            String[] requestLine = lines[0].split(" ");
            if (requestLine.length < 2) {
                sendError(out, 400, "Bad Request");
                return;
            }
            String method = requestLine[0].toUpperCase(Locale.US);
            String target = requestLine[1];

            Map<String, String> headers = new HashMap<>();
            for (int i = 1; i < lines.length; i++) {
                int idx = lines[i].indexOf(':');
                if (idx > 0) {
                    headers.put(lines[i].substring(0, idx).trim().toLowerCase(Locale.US),
                            lines[i].substring(idx + 1).trim());
                }
            }

            if ("OPTIONS".equals(method)) {
                writeHead(out, 204, "No Content", null, 0, false, null);
                out.flush();
                return;
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendError(out, 405, "Method Not Allowed");
                return;
            }

            int q = target.indexOf('?');
            String path = q >= 0 ? target.substring(0, q) : target;
            String query = q >= 0 ? target.substring(q + 1) : "";

            if (path.equals(PATH_PREFIX + "health")) {
                byte[] body = "ok".getBytes("UTF-8");
                writeHead(out, 200, "OK", "text/plain; charset=utf-8", body.length, false, null);
                if ("GET".equals(method)) out.write(body);
                out.flush();
                return;
            }
            if (!path.startsWith(PATH_PREFIX)) {
                sendError(out, 404, "Not Found");
                return;
            }

            Map<String, String> params = parseQuery(query);
            String url = params.get("url");
            String ekey = params.get("ekey");
            if (url == null || url.isEmpty()) {
                sendError(out, 400, "Missing url");
                return;
            }
            if (!url.startsWith("http://") && !url.startsWith("https://")) {
                sendError(out, 400, "Only http(s) origin is allowed");
                return;
            }
            if (ekey == null || ekey.isEmpty()) {
                sendError(out, 400, "Missing ekey");
                return;
            }
            if (ekey.length() > 48 * 1024) {
                sendError(out, 400, "ekey too large");
                return;
            }
            // 部分客户端可能把 base64 里的 '+' 当成空格传过来
            ekey = ekey.replace(' ', '+');

            String ext = extensionOf(path);
            String referer = params.get("referer");
            String ua = params.get("ua");

            String cacheKey = url + "|" + ekey;
            Track track = tracks.get(cacheKey);
            if (track == null) {
                try {
                    track = new Track(url, ekey, ext, buildUpstreamHeaders(headers, referer, ua));
                } catch (QmcCrypto.QmcException e) {
                    sendError(out, 400, "Bad ekey: " + e.getMessage());
                    return;
                }
                Track previous = tracks.put(cacheKey, track);
                if (previous != null) track = previous;
            }

            long total = track.size();
            if (total <= 0) {
                sendError(out, 502, "Cannot determine origin size");
                return;
            }

            String rangeHeader = headers.get("range");
            Range range = Range.parse(rangeHeader, total);
            if (range != null && range.invalid) {
                writeHead(out, 416, "Range Not Satisfiable", track.contentType, 0, false,
                        "bytes */" + total);
                out.flush();
                return;
            }

            long start = range == null ? 0 : range.start;
            long end = range == null ? total - 1 : range.end;
            long length = end - start + 1;

            writeHead(out, range == null ? 200 : 206,
                    range == null ? "OK" : "Partial Content",
                    track.contentType, length, true,
                    range == null ? null : "bytes " + start + "-" + end + "/" + total);
            headersSent = true;

            if ("HEAD".equals(method) || length <= 0) {
                out.flush();
                return;
            }

            streamBody(track, start, end, out);
            out.flush();
        } catch (Exception e) {
            if (!headersSent) {
                try {
                    OutputStream out = client.getOutputStream();
                    out.write(("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                            .getBytes("UTF-8"));
                    out.flush();
                    headersSent = true;
                } catch (Exception ignored) {
                }
            }
            // 响应头已经发出时只能断流，绝不能再往 body 里写 HTTP 报文
            if (headersSent) {
                System.err.println("[QmcRelay] stream aborted: " + e.getMessage());
            }
        } finally {
            try {
                client.close();
            } catch (IOException ignored) {
            }
        }
    }

    private void streamBody(Track track, long start, long end, OutputStream out) throws IOException {
        HttpURLConnection conn = null;
        InputStream in = null;
        try {
            // 每个请求独立构造 cipher：解密器虽然是纯函数式的，但这样能彻底避免共享状态
            QmcCrypto.StreamCipher cipher;
            try {
                cipher = QmcCrypto.createCipher(track.masterKey);
            } catch (QmcCrypto.QmcException e) {
                throw new IOException("bad decryption key: " + e.getMessage());
            }

            conn = open(track.url, start, end, track.headers);
            int code = conn.getResponseCode();
            if (code != 200 && code != 206) {
                throw new IOException("origin HTTP " + code);
            }
            // 少数 CDN 会把 Range 收敛到自己的边界（返回的起点与我们请求的不一致）。
            // 解密是位置相关的流密码，起点错一个字节整段就全是噪声，
            // 所以必须按 Content-Range 的真实起点对齐，而不是想当然地从 start 开始。
            long bodyStart = 0L;
            if (code == 206) {
                long parsed = parseContentRangeStart(conn.getHeaderField("Content-Range"));
                bodyStart = parsed >= 0 ? parsed : start;
            }
            in = conn.getInputStream();
            if (bodyStart < start) {
                skipFully(in, start - bodyStart);
            } else if (bodyStart > start) {
                throw new IOException("origin range starts at " + bodyStart
                        + " but " + start + " was requested");
            }

            long remaining = end - start + 1;
            long pos = start;
            byte[] buffer = new byte[BUFFER_SIZE];
            while (remaining > 0) {
                int want = (int) Math.min(buffer.length, remaining);
                int read = in.read(buffer, 0, want);
                if (read <= 0) break;
                cipher.decrypt(buffer, 0, read, pos);
                out.write(buffer, 0, read);
                pos += read;
                remaining -= read;
            }
            out.flush();
        } finally {
            if (in != null) try { in.close(); } catch (IOException ignored) {}
            if (conn != null) conn.disconnect();
        }
    }

    private static void skipFully(InputStream in, long bytes) throws IOException {
        long remaining = bytes;
        byte[] skip = new byte[32 * 1024];
        while (remaining > 0) {
            int read = in.read(skip, 0, (int) Math.min(skip.length, remaining));
            if (read <= 0) throw new IOException("origin stream ended while skipping");
            remaining -= read;
        }
    }

    /**
     * 解析 {@code Content-Range: bytes 123-456/789} 的起始偏移。
     * 解析不出来返回 -1，调用方按“服务器按请求返回”处理。
     */
    private static long parseContentRangeStart(String header) {
        if (header == null) return -1;
        String value = header.trim();
        int space = value.indexOf(' ');
        if (space >= 0) value = value.substring(space + 1).trim();
        if (!value.startsWith("bytes")) return -1;
        value = value.substring(5).trim();
        int dash = value.indexOf('-');
        if (dash <= 0) return -1;
        try {
            long parsed = Long.parseLong(value.substring(0, dash).trim());
            return parsed >= 0 ? parsed : -1;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private static Map<String, String> buildUpstreamHeaders(Map<String, String> clientHeaders,
                                                            String referer, String ua) {
        Map<String, String> result = new HashMap<>();
        String clientUa = clientHeaders.get("user-agent");
        String clientReferer = clientHeaders.get("referer");
        String cookie = clientHeaders.get("cookie");
        String origin = clientHeaders.get("origin");

        result.put("User-Agent", firstNonEmpty(ua, clientUa,
                "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) "
                        + "Chrome/120.0 Mobile Safari/537.36"));
        String finalReferer = firstNonEmpty(referer, clientReferer);
        if (finalReferer != null) result.put("Referer", finalReferer);
        if (cookie != null && !cookie.isEmpty()) result.put("Cookie", cookie);
        if (origin != null && !origin.isEmpty()) result.put("Origin", origin);
        return result;
    }

    private static String firstNonEmpty(String... values) {
        for (String value : values) {
            if (value != null && !value.isEmpty()) return value;
        }
        return null;
    }

    private static HttpURLConnection open(String url, long start, long end,
                                          Map<String, String> extraHeaders) throws IOException {
        return open(url, start, end, extraHeaders, "GET");
    }

    private static HttpURLConnection open(String url, long start, long end,
                                          Map<String, String> extraHeaders, String method)
            throws IOException {
        String current = url;
        for (int redirect = 0; redirect < 5; redirect++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            // 必须在 connect 之前设置，否则会抛 "Method cannot be reset"
            conn.setRequestMethod(method);
            conn.setRequestProperty("Accept", "*/*");
            // 必须禁用压缩：压缩后的 Content-Length 与密文偏移不再对应
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (extraHeaders != null) {
                for (Map.Entry<String, String> entry : extraHeaders.entrySet()) {
                    conn.setRequestProperty(entry.getKey(), entry.getValue());
                }
            }
            if (start >= 0) {
                conn.setRequestProperty("Range", "bytes=" + start + "-" + (end >= start ? end : start));
            }

            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null) throw new IOException("redirect without Location");
                current = new URL(new URL(current), location).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("too many redirects");
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream(1024);
        int b;
        int w0 = -1, w1 = -1, w2 = -1, w3 = -1;
        while ((b = in.read()) != -1) {
            buffer.write(b);
            w3 = w2;
            w2 = w1;
            w1 = w0;
            w0 = b;
            // 同时兼容标准 CRLF 与只发 LF 的客户端
            if (w0 == '\n' && w1 == '\n') break;
            if (w0 == '\n' && w1 == '\r' && w2 == '\n' && w3 == '\r') break;
            if (buffer.size() > MAX_HEAD_BYTES) break;
        }
        if (buffer.size() == 0) return null;
        return buffer.toString("UTF-8");
    }

    private static void writeHead(OutputStream out, int code, String reason, String contentType,
                                  long length, boolean acceptRanges, String contentRange)
            throws IOException {
        StringBuilder sb = new StringBuilder(256);
        sb.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        if (contentType != null) sb.append("Content-Type: ").append(contentType).append("\r\n");
        sb.append("Content-Length: ").append(length).append("\r\n");
        if (acceptRanges) sb.append("Accept-Ranges: bytes\r\n");
        if (contentRange != null) sb.append("Content-Range: ").append(contentRange).append("\r\n");
        sb.append("Cache-Control: no-store\r\n");
        sb.append("Access-Control-Allow-Origin: *\r\n");
        sb.append("Access-Control-Allow-Headers: *\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes("UTF-8"));
    }

    private static void sendError(OutputStream out, int code, String message) throws IOException {
        byte[] body = message.getBytes("UTF-8");
        StringBuilder sb = new StringBuilder(160);
        sb.append("HTTP/1.1 ").append(code).append(" Error\r\n");
        sb.append("Content-Type: text/plain; charset=utf-8\r\n");
        sb.append("Content-Length: ").append(body.length).append("\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes("UTF-8"));
        out.write(body);
        out.flush();
    }

    private static Map<String, String> parseQuery(String query) {
        Map<String, String> params = new HashMap<>();
        if (query.isEmpty()) return params;
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq <= 0) continue;
            try {
                String key = URLDecoder.decode(pair.substring(0, eq), "UTF-8");
                String value = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                params.put(key, value);
            } catch (Exception ignored) {
            }
        }
        return params;
    }

    private static String extensionOf(String path) {
        int slash = path.lastIndexOf('/');
        int dot = path.lastIndexOf('.');
        if (dot > slash && dot < path.length() - 1) {
            return path.substring(dot + 1).toLowerCase(Locale.US);
        }
        return "flac";
    }

    public static String contentTypeOf(String ext) {
        switch (ext) {
            case "mp3":
                return "audio/mpeg";
            case "ogg":
            case "opus":
                return "audio/ogg";
            case "mp4":
            case "m4a":
                return "audio/mp4";
            case "wav":
                return "audio/wav";
            case "aac":
                return "audio/aac";
            case "flac":
            default:
                return "audio/flac";
        }
    }

    /** 一首加密音轨：复用 master key 与已探测的大小。 */
    private static final class Track {
        final String url;
        final byte[] masterKey;
        final String contentType;
        final Map<String, String> headers;
        private volatile long size = -1;

        Track(String url, String ekey, String ext, Map<String, String> headers)
                throws QmcCrypto.QmcException {
            this.url = url;
            this.masterKey = QmcCrypto.deriveMasterKey(ekey);
            this.contentType = contentTypeOf(ext);
            this.headers = headers;
        }

        long size() throws IOException {
            long cached = size;
            if (cached > 0) return cached;

            synchronized (this) {
                if (size > 0) return size;

                // 先试 HEAD：大多数 CDN 支持，且不会拉数据
                long detected = probeSize(true);
                if (detected <= 0) detected = probeSize(false);
                if (detected <= 0) throw new IOException("cannot determine remote size");
                size = detected;
                return detected;
            }
        }

        private long probeSize(boolean head) {
            HttpURLConnection conn = null;
            try {
                conn = open(url, head ? -1 : 0, head ? -1 : 0, headers, head ? "HEAD" : "GET");
                int code = conn.getResponseCode();
                if (code != 200 && code != 206) return -1;

                String contentRange = conn.getHeaderField("Content-Range");
                if (contentRange != null) {
                    int slash = contentRange.lastIndexOf('/');
                    if (slash >= 0) {
                        try {
                            long total = Long.parseLong(contentRange.substring(slash + 1).trim());
                            if (total > 0) return total;
                        } catch (NumberFormatException ignored) {
                        }
                    }
                }
                String contentLength = conn.getHeaderField("Content-Length");
                if (contentLength != null) {
                    try {
                        long total = Long.parseLong(contentLength.trim());
                        if (total > 0) return total;
                    } catch (NumberFormatException ignored) {
                    }
                }
                return -1;
            } catch (IOException e) {
                return -1;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
    }

    private static final class Range {
        final long start;
        final long end;
        final boolean invalid;

        private Range(long start, long end, boolean invalid) {
            this.start = start;
            this.end = end;
            this.invalid = invalid;
        }

        static Range parse(String header, long total) {
            if (header == null) return null;
            String value = header.trim();
            if (!value.startsWith("bytes=")) return null;
            value = value.substring(6).trim();
            int comma = value.indexOf(',');
            if (comma >= 0) value = value.substring(0, comma);

            int dash = value.indexOf('-');
            if (dash < 0) return new Range(0, 0, true);
            String startText = value.substring(0, dash).trim();
            String endText = value.substring(dash + 1).trim();

            try {
                if (startText.isEmpty()) {
                    if (endText.isEmpty()) return new Range(0, 0, true);
                    long suffix = Long.parseLong(endText);
                    if (suffix <= 0) return new Range(0, 0, true);
                    long start = Math.max(0, total - suffix);
                    return new Range(start, total - 1, false);
                }

                long start = Long.parseLong(startText);
                if (start < 0 || start >= total) return new Range(0, 0, true);
                long end = endText.isEmpty() ? total - 1 : Long.parseLong(endText);
                if (end < start) return new Range(0, 0, true);
                if (end >= total) end = total - 1;
                return new Range(start, end, false);
            } catch (NumberFormatException e) {
                return new Range(0, 0, true);
            }
        }
    }
}
