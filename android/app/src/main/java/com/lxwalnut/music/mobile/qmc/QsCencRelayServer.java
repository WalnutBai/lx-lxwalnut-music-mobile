package com.lxwalnut.music.mobile.qmc;

import java.io.BufferedOutputStream;
import java.io.ByteArrayInputStream;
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
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * 汽水 CENC(hi_res/spatial) 本地流式解密中继。
 * 复用 QmcRelayServer 的手写 HTTP/Range 框架，但用 CencStreamDecoder 做真正的 AES-CTR 解密。
 *
 * register(url, cekHex, headers) -> http://127.0.0.1:<port>/qscenc/<token>.m4a
 * 播放器按 Range 请求；服务边从上游下载 mdat 密文边解密输出，首帧无需等整首下载完。
 */
public final class QsCencRelayServer {
    public static final String PATH_PREFIX = "/qscenc/";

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
        executor = new ThreadPoolExecutor(MAX_WORKERS, MAX_WORKERS, 60L, TimeUnit.SECONDS,
                new ArrayBlockingQueue<Runnable>(64),
                r -> {
                    Thread t = new Thread(r, "qscenc-relay-worker");
                    t.setDaemon(true);
                    return t;
                }, new ThreadPoolExecutor.AbortPolicy());
        serverSocket = socket;
        port = socket.getLocalPort();
        running = true;
        Thread accept = new Thread(this::acceptLoop, "qscenc-relay-accept");
        accept.setDaemon(true);
        accept.start();
        return port;
    }

    public int getPort() { return port; }

    public synchronized void stop() {
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (IOException ignored) {}
        serverSocket = null;
        port = -1;
        tracks.clear();
        if (executor != null) { executor.shutdownNow(); executor = null; }
    }

    /** 注册一个 CENC 流，返回本地代理 URL。cekHex 为 32 位十六进制（16 字节 AES key）。 */
    public String register(String url, String cekHex, Map<String, String> extraHeaders) throws IOException {
        if (url == null || (!url.startsWith("http://") && !url.startsWith("https://")))
            throw new IOException("CENC source must be http(s)");
        if (cekHex == null || !cekHex.trim().matches("(?i)^[0-9a-f]{32}$"))
            throw new IOException("invalid cek (expected 32 hex chars)");
        start();
        byte[] cek = hexToBytes(cekHex.trim());

        // 探测需要在 fetch 过程中拿到上游总长，用带状态的 fetcher
        StatefulFetcher fetcher = new StatefulFetcher();
        CencStreamDecoder decoder = CencStreamDecoder.create(url, extraHeaders, cek, fetcher);

        String token = UUID.randomUUID().toString().replace("-", "");
        Track track = new Track(url, extraHeaders, decoder);
        tracks.put(token, track);
        return "http://127.0.0.1:" + port + PATH_PREFIX + token + ".m4a";
    }

    /** 带状态的上游 Range 拉取器，记录 Content-Range 里的总大小 */
    private static final class StatefulFetcher implements CencStreamDecoder.RangeFetcher {
        private volatile long total = -1;
        public byte[] fetch(String url, Map<String, String> h, long s, long e) throws IOException {
            HttpURLConnection conn = open(url, s, e, h);
            try {
                int code = conn.getResponseCode();
                if (code != 200 && code != 206) throw new IOException("upstream HTTP " + code);
                String cr = conn.getHeaderField("Content-Range");
                if (cr != null) {
                    int slash = cr.lastIndexOf('/');
                    if (slash >= 0) {
                        try { total = Long.parseLong(cr.substring(slash + 1).trim()); } catch (Exception ignored) {}
                    }
                }
                if (total < 0) {
                    String cl = conn.getHeaderField("Content-Length");
                    if (cl != null) { try { total = Long.parseLong(cl.trim()); } catch (Exception ignored) {} }
                }
                InputStream in = conn.getInputStream();
                long bodyStart = 0;
                if (code == 206) {
                    long parsed = parseContentRangeStart(cr);
                    bodyStart = parsed >= 0 ? parsed : s;
                }
                if (bodyStart < s) skipFully(in, s - bodyStart);
                else if (bodyStart > s) throw new IOException("upstream range mismatch");
                long expected = e - s + 1;
                ByteArrayOutputStream out = new ByteArrayOutputStream((int) Math.min(expected, 1 << 20));
                byte[] buf = new byte[64 * 1024];
                long rem = expected;
                while (rem > 0) {
                    int want = (int) Math.min(buf.length, rem);
                    int n = in.read(buf, 0, want);
                    if (n <= 0) break;
                    out.write(buf, 0, n);
                    rem -= n;
                }
                byte[] result = out.toByteArray();
                // 探测阶段可能请求超出文件尾（如 0-262143 但文件仅 496 字节），
                // 上游按实际长度返回即可，不能因少于 expected 就报错。
                if (result.length == 0 && expected > 0) throw new IOException("empty upstream range");
                return result;
            } finally {
                conn.disconnect();
            }
        }
        public long totalSize() { return total; }
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket client = serverSocket.accept();
                client.setTcpNoDelay(true);
                ThreadPoolExecutor pool = executor;
                if (pool == null) { client.close(); continue; }
                try { pool.execute(() -> handleClient(client)); }
                catch (Exception rejected) { try { client.close(); } catch (IOException ignored) {} }
            } catch (IOException e) {
                if (running) System.err.println("[QsCencRelay] accept error: " + e.getMessage());
            }
        }
    }

    private void handleClient(Socket client) {
        boolean headersSent = false;
        try {
            client.setSoTimeout(READ_TIMEOUT_MS);
            InputStream in = client.getInputStream();
            OutputStream out = new BufferedOutputStream(client.getOutputStream(), 32 * 1024);
            String head = readHead(in);
            if (head == null) return;
            String[] lines = head.split("\r\n");
            String[] req = lines[0].split(" ");
            if (req.length < 2) { sendError(out, 400, "Bad Request"); return; }
            String method = req[0].toUpperCase(Locale.US);
            String target = req[1];
            Map<String, String> headers = new HashMap<>();
            for (int i = 1; i < lines.length; i++) {
                int idx = lines[i].indexOf(':');
                if (idx > 0) headers.put(lines[i].substring(0, idx).trim().toLowerCase(Locale.US),
                        lines[i].substring(idx + 1).trim());
            }
            if ("OPTIONS".equals(method)) { writeHead(out, 204, "No Content", null, 0, false, null); out.flush(); return; }
            if (!"GET".equals(method) && !"HEAD".equals(method)) { sendError(out, 405, "Method Not Allowed"); return; }
            int q = target.indexOf('?');
            String path = q >= 0 ? target.substring(0, q) : target;
            if (path.equals(PATH_PREFIX + "health")) {
                byte[] body = "ok".getBytes("UTF-8");
                writeHead(out, 200, "OK", "text/plain; charset=utf-8", body.length, false, null);
                if ("GET".equals(method)) out.write(body);
                out.flush();
                return;
            }
            if (!path.startsWith(PATH_PREFIX)) { sendError(out, 404, "Not Found"); return; }
            String token = path.substring(PATH_PREFIX.length()).replaceFirst("\\.m4a$", "");
            Track track = tracks.get(token);
            if (track == null) { sendError(out, 404, "unknown stream"); return; }

            long total = track.decoder.outputTotalSize();
            Range range = Range.parse(headers.get("range"), total);
            if (range != null && range.invalid) {
                writeHead(out, 416, "Range Not Satisfiable", track.decoder.contentType(), 0, false, "bytes */" + total);
                out.flush();
                return;
            }
            long start = range == null ? 0 : range.start;
            long end = range == null ? total - 1 : range.end;
            long length = end - start + 1;
            writeHead(out, range == null ? 200 : 206, range == null ? "OK" : "Partial Content",
                    track.decoder.contentType(), length, true,
                    range == null ? null : "bytes " + start + "-" + end + "/" + total);
            headersSent = true;
            if ("HEAD".equals(method) || length <= 0) { out.flush(); return; }
            streamBody(track, start, end, out);
            out.flush();
        } catch (Exception e) {
            if (!headersSent) {
                try {
                    OutputStream out = client.getOutputStream();
                    out.write("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes("UTF-8"));
                    out.flush();
                } catch (Exception ignored) {}
            } else {
                System.err.println("[QsCencRelay] stream aborted: " + e.getMessage());
            }
        } finally {
            try { client.close(); } catch (IOException ignored) {}
        }
    }

    private void streamBody(Track track, long start, long end, OutputStream out) throws IOException {
        CencStreamDecoder dec = track.decoder;
        long headerSize = dec.headerSize();
        // 1) header 部分（内存）
        if (start < headerSize) {
            long hEnd = Math.min(end + 1, headerSize);
            byte[] header = dec.header();
            out.write(header, (int) start, (int) (hEnd - start));
        }
        // 2) mdat 部分（边下边解密）
        if (end >= headerSize) {
            long relStart = Math.max(start, headerSize) - headerSize;
            long relEnd = end - headerSize;
            long srcStart = dec.mdatFileOffset() + relStart;
            long srcEnd = dec.mdatFileOffset() + relEnd;
            HttpURLConnection conn = open(track.url, srcStart, srcEnd, track.headers);
            try {
                int code = conn.getResponseCode();
                if (code != 200 && code != 206) throw new IOException("upstream HTTP " + code);
                InputStream in = conn.getInputStream();
                long bodyStart = 0;
                if (code == 206) {
                    long parsed = parseContentRangeStart(conn.getHeaderField("Content-Range"));
                    bodyStart = parsed >= 0 ? parsed : srcStart;
                }
                if (bodyStart < srcStart) skipFully(in, srcStart - bodyStart);
                else if (bodyStart > srcStart) throw new IOException("upstream range mismatch");

                long pos = relStart;
                long remaining = relEnd - relStart + 1;
                byte[] buf = new byte[BUFFER_SIZE];
                while (remaining > 0) {
                    int want = (int) Math.min(buf.length, remaining);
                    int n = in.read(buf, 0, want);
                    if (n <= 0) break;
                    dec.decrypt(pos, buf, 0, n);
                    out.write(buf, 0, n);
                    pos += n;
                    remaining -= n;
                }
            } finally {
                conn.disconnect();
            }
        }
        out.flush();
    }

    // ---------- 工具 ----------
    private static final class Track {
        final String url;
        final Map<String, String> headers;
        final CencStreamDecoder decoder;
        Track(String url, Map<String, String> headers, CencStreamDecoder decoder) {
            this.url = url;
            this.headers = headers;
            this.decoder = decoder;
        }
    }

    private static HttpURLConnection open(String url, long start, long end, Map<String, String> extra) throws IOException {
        String current = url;
        for (int redirect = 0; redirect < 5; redirect++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (extra != null) for (Map.Entry<String, String> e : extra.entrySet())
                conn.setRequestProperty(e.getKey(), e.getValue());
            if (start >= 0) conn.setRequestProperty("Range", "bytes=" + start + "-" + (end >= start ? end : start));
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null) throw new IOException("redirect without Location");
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("too many redirects");
    }

    private static byte[] fetchRange(String url, Map<String, String> h, long s, long e) throws IOException {
        HttpURLConnection conn = open(url, s, e, h);
        try {
            int code = conn.getResponseCode();
            if (code != 200 && code != 206) throw new IOException("upstream HTTP " + code);
            InputStream in = conn.getInputStream();
            long bodyStart = 0;
            if (code == 206) {
                long parsed = parseContentRangeStart(conn.getHeaderField("Content-Range"));
                bodyStart = parsed >= 0 ? parsed : s;
            }
            if (bodyStart < s) skipFully(in, s - bodyStart);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            long rem = e - s + 1;
            while (rem > 0) {
                int n = in.read(buf, 0, (int) Math.min(buf.length, rem));
                if (n <= 0) break;
                out.write(buf, 0, n);
                rem -= n;
            }
            return out.toByteArray();
        } finally { conn.disconnect(); }
    }

    private static void skipFully(InputStream in, long bytes) throws IOException {
        long rem = bytes;
        byte[] buf = new byte[32 * 1024];
        while (rem > 0) {
            int n = in.read(buf, 0, (int) Math.min(buf.length, rem));
            if (n <= 0) throw new IOException("upstream ended while skipping");
            rem -= n;
        }
    }

    private static long parseContentRangeStart(String header) {
        // Content-Range: bytes START-END/TOTAL
        if (header == null) return -1;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("bytes\\s+(\\d+)\\s*-", java.util.regex.Pattern.CASE_INSENSITIVE)
                .matcher(header);
        if (!m.find()) return -1;
        try { return Long.parseLong(m.group(1)); } catch (NumberFormatException e) { return -1; }
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream(1024);
        int b, w0 = -1, w1 = -1, w2 = -1, w3 = -1;
        while ((b = in.read()) != -1) {
            buf.write(b);
            w3 = w2; w2 = w1; w1 = w0; w0 = b;
            if (w0 == '\n' && w1 == '\n') break;
            if (w0 == '\n' && w1 == '\r' && w2 == '\n' && w3 == '\r') break;
            if (buf.size() > MAX_HEAD_BYTES) break;
        }
        return buf.size() == 0 ? null : buf.toString("UTF-8");
    }

    private static void writeHead(OutputStream out, int code, String reason, String contentType,
                                  long length, boolean acceptRanges, String contentRange) throws IOException {
        StringBuilder sb = new StringBuilder(256);
        sb.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        if (contentType != null) sb.append("Content-Type: ").append(contentType).append("\r\n");
        sb.append("Content-Length: ").append(length).append("\r\n");
        if (acceptRanges) sb.append("Accept-Ranges: bytes\r\n");
        if (contentRange != null) sb.append("Content-Range: ").append(contentRange).append("\r\n");
        sb.append("Cache-Control: no-store\r\n");
        sb.append("Access-Control-Allow-Origin: *\r\n");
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

    private static byte[] hexToBytes(String h) {
        byte[] out = new byte[h.length() / 2];
        for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(h.substring(i * 2, i * 2 + 2), 16);
        return out;
    }

    private static final class Range {
        final long start, end;
        final boolean invalid;
        private Range(long s, long e, boolean inv) { start = s; end = e; invalid = inv; }
        static Range parse(String header, long total) {
            if (header == null) return null;
            String v = header.trim();
            if (!v.startsWith("bytes=")) return null;
            v = v.substring(6).trim();
            int comma = v.indexOf(',');
            if (comma >= 0) v = v.substring(0, comma);
            int dash = v.indexOf('-');
            if (dash < 0) return new Range(0, 0, true);
            String st = v.substring(0, dash).trim();
            String en = v.substring(dash + 1).trim();
            try {
                if (st.isEmpty()) {
                    if (en.isEmpty()) return new Range(0, 0, true);
                    long suffix = Long.parseLong(en);
                    if (suffix <= 0) return new Range(0, 0, true);
                    return new Range(Math.max(0, total - suffix), total - 1, false);
                }
                long s = Long.parseLong(st);
                if (s < 0 || s >= total) return new Range(0, 0, true);
                long e = en.isEmpty() ? total - 1 : Long.parseLong(en);
                if (e < s) return new Range(0, 0, true);
                if (e >= total) e = total - 1;
                return new Range(s, e, false);
            } catch (NumberFormatException ex) { return new Range(0, 0, true); }
        }
    }
}
