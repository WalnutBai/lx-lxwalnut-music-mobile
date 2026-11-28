package com.lxwalnut.music.mobile.recognition;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.lxwalnut.music.mobile.R;

import java.io.ByteArrayOutputStream;

public class MusicRecognitionCaptureService extends Service {
    public interface Listener {
        void onCaptureStarted();
        void onCaptureProgress(int remainingSeconds);
        void onCaptureComplete(byte[] pcmData);
        void onCaptureError(String message);
    }

    private static final String TAG = "RecognitionCapture";
    private static final String CHANNEL_ID = "music_recognition_capture";
    private static final String ACTION_START = "recognition.capture.START";
    private static final String ACTION_STOP = "recognition.capture.STOP";
    private static final String EXTRA_RESULT_CODE = "resultCode";
    private static final String EXTRA_RESULT_DATA = "resultData";
    private static final int NOTIFICATION_ID = 9013;
    private static final int SAMPLE_RATE = 8000;
    private static final int RECORD_DURATION_SECONDS = 10;

    private static volatile Listener listener;
    private volatile boolean capturing;
    private volatile boolean cleaningUp;
    private AudioRecord audioRecord;
    private MediaProjection mediaProjection;

    public static void startCapture(Context context, int resultCode, Intent resultData, Listener captureListener) {
        listener = captureListener;
        Intent intent = new Intent(context, MusicRecognitionCaptureService.class);
        intent.setAction(ACTION_START);
        intent.putExtra(EXTRA_RESULT_CODE, resultCode);
        intent.putExtra(EXTRA_RESULT_DATA, resultData);
        ContextCompat.startForegroundService(context, intent);
    }

    public static void stopCapture(Context context) {
        listener = null;
        context.stopService(new Intent(context, MusicRecognitionCaptureService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        if (ACTION_STOP.equals(intent.getAction())) {
            stopCaptureInternal();
            return START_NOT_STICKY;
        }
        if (!ACTION_START.equals(intent.getAction())) return START_NOT_STICKY;

        startAsForeground();
        int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0);
        Intent resultData = intent.getParcelableExtra(EXTRA_RESULT_DATA);
        startPlaybackCapture(resultCode, resultData);
        return START_NOT_STICKY;
    }

    private void startAsForeground() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    getString(R.string.recognition_capture_channel_name),
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(getString(R.string.recognition_capture_title))
                .setContentText(getString(R.string.recognition_capture_text))
                .setSmallIcon(R.drawable.ic_recognition_netease)
                .setOngoing(true)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void startPlaybackCapture(int resultCode, Intent resultData) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            fail("系统内声音识别需要 Android 10 或更高版本");
            return;
        }
        if (resultData == null) {
            fail("未获得系统音频捕获授权");
            return;
        }
        try {
            MediaProjectionManager projectionManager =
                    (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (projectionManager == null) throw new IllegalStateException("MediaProjection unavailable");
            mediaProjection = projectionManager.getMediaProjection(resultCode, resultData);
            if (mediaProjection == null) throw new IllegalStateException("MediaProjection permission rejected");
            mediaProjection.registerCallback(new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    if (capturing && !cleaningUp) fail("系统停止了音频捕获");
                }
            }, null);

            AudioPlaybackCaptureConfiguration captureConfig =
                    new AudioPlaybackCaptureConfiguration.Builder(mediaProjection)
                            .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                            .addMatchingUsage(AudioAttributes.USAGE_GAME)
                            .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                            .build();
            AudioFormat format = new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(SAMPLE_RATE)
                    .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                    .build();
            int bufferSize = AudioRecord.getMinBufferSize(
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
            );
            if (bufferSize <= 0) throw new IllegalStateException("Audio buffer unavailable: " + bufferSize);
            audioRecord = new AudioRecord.Builder()
                    .setAudioFormat(format)
                    .setBufferSizeInBytes(bufferSize * 2)
                    .setAudioPlaybackCaptureConfig(captureConfig)
                    .build();
            if (audioRecord.getState() != AudioRecord.STATE_INITIALIZED) {
                throw new IllegalStateException("系统音频录制器初始化失败");
            }

            capturing = true;
            audioRecord.startRecording();
            Listener currentListener = listener;
            if (currentListener != null) currentListener.onCaptureStarted();
            new Thread(() -> recordAudio(bufferSize), "RecognitionPlaybackCapture").start();
        } catch (Exception e) {
            Log.e(TAG, "Unable to start playback capture", e);
            fail("系统内声音捕获失败: " + e.getMessage());
        }
    }

    private void recordAudio(int bufferSize) {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[bufferSize];
        int totalBytes = SAMPLE_RATE * RECORD_DURATION_SECONDS * 2;
        int bytesRead = 0;
        int lastRemaining = RECORD_DURATION_SECONDS;
        while (capturing && bytesRead < totalBytes) {
            AudioRecord recorder = audioRecord;
            if (recorder == null) break;
            int read = recorder.read(buffer, 0, Math.min(buffer.length, totalBytes - bytesRead));
            if (read > 0) {
                output.write(buffer, 0, read);
                bytesRead += read;
                int remaining = Math.max(0, (totalBytes - bytesRead) / (SAMPLE_RATE * 2));
                if (remaining != lastRemaining) {
                    lastRemaining = remaining;
                    Listener currentListener = listener;
                    if (currentListener != null) currentListener.onCaptureProgress(remaining);
                }
            } else if (read < 0) {
                fail("读取系统内声音失败: " + read);
                return;
            }
        }
        boolean completed = capturing && bytesRead >= totalBytes;
        byte[] pcmData = output.toByteArray();
        cleanupCapture();
        if (completed) {
            Listener currentListener = listener;
            listener = null;
            if (currentListener != null) currentListener.onCaptureComplete(pcmData);
        }
        stopSelf();
    }

    private void fail(String message) {
        Listener currentListener = listener;
        listener = null;
        cleanupCapture();
        if (currentListener != null) currentListener.onCaptureError(message);
        stopSelf();
    }

    private void stopCaptureInternal() {
        listener = null;
        cleanupCapture();
        stopSelf();
    }

    private void cleanupCapture() {
        cleaningUp = true;
        capturing = false;
        AudioRecord recorder = audioRecord;
        audioRecord = null;
        if (recorder != null) {
            try {
                recorder.stop();
            } catch (Exception ignored) {
            }
            recorder.release();
        }
        MediaProjection projection = mediaProjection;
        mediaProjection = null;
        if (projection != null) projection.stop();
        cleaningUp = false;
        stopForeground(true);
    }

    @Override
    public void onDestroy() {
        cleanupCapture();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
