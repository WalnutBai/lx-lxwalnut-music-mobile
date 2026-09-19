package com.lxwalnut.music.mobile.lyric;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Bundle;
import android.util.Log;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.WritableMap;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Objects;

public class Lyric extends LyricPlayer {
  /**
   * 桌面歌词窗口「当前行之外」最多预生成几行（当前行 + `MAX_DESKTOP_LINES` 已覆盖设置里
   * `MaxLineNum.tsx` 的整个量程 1~8）。实际显示多少行仍由 `LyricView.maxLineNum` 截断，
   * 这里只是别无限铺（一首歌几百行）。
   */
  private static final int MAX_DESKTOP_LINES = 8;

  LyricView lyricView = null;
  LyricEvent lyricEvent = null;
  ReactApplicationContext reactAppContext;

  boolean isRunPlayer = false;
  // String lastText = "LX-X Music ^-^";
  int lastLine = 0;
  List lines = new ArrayList();
  boolean isShowTranslation;
  boolean isShowRoma;
  boolean isShowLyricView = false;
  boolean isSendLyricTextEvent = false;
  boolean isScreenOff = false;
  String lyricText = "";
  String translationText = "";
  String romaLyricText = "";
  String wordLyricText = "";

  Lyric(ReactApplicationContext reactContext, boolean isShowTranslation, boolean isShowRoma, float playbackRate) {
    this.reactAppContext = reactContext;
    this.isShowTranslation = isShowTranslation;
    this.isShowRoma = isShowRoma;
    this.playbackRate = playbackRate;
    registerScreenBroadcastReceiver();
    // checkA2DPConnection(reactContext);
  }

  private void registerScreenBroadcastReceiver() {
    final IntentFilter theFilter = new IntentFilter();
    /** System Defined Broadcast */
    theFilter.addAction(Intent.ACTION_SCREEN_ON);
    theFilter.addAction(Intent.ACTION_SCREEN_OFF);

    BroadcastReceiver screenOnOffReceiver = new BroadcastReceiver() {
      @Override
      public void onReceive(Context context, Intent intent) {
        String strAction = intent.getAction();

        switch (Objects.requireNonNull(strAction)) {
          case Intent.ACTION_SCREEN_OFF:
            Log.d("Lyric", "ACTION_SCREEN_OFF");
            handleScreenOff();
            break;
          case Intent.ACTION_SCREEN_ON:
            Log.d("Lyric", "ACTION_SCREEN_ON");
            handleScreenOn();
            break;
        }
      }
    };

    reactAppContext.registerReceiver(screenOnOffReceiver, theFilter);
  }

  // private void checkA2DPConnection(Context context) {
  //   BluetoothAdapter bluetoothAdapter = BluetoothAdapter.getDefaultAdapter();

  //   if (bluetoothAdapter != null && bluetoothAdapter.isEnabled()) {
  //     bluetoothAdapter.getProfileProxy(context, new BluetoothProfile.ServiceListener() {
  //       @Override
  //       public void onServiceConnected(int profile, BluetoothProfile proxy) {
  //         if (profile == BluetoothProfile.A2DP) {
  //           List<BluetoothDevice> connectedDevices = proxy.getConnectedDevices();
  //           if (!connectedDevices.isEmpty()) {
  //             System.out.println("已连接的 A2DP 媒体设备：");
  //             for (BluetoothDevice device : connectedDevices) {
  //               System.out.println("设备名称: " + "地址: " + device.getAddress());
  //             }
  //           } else {
  //             System.out.println("没有连接的 A2DP 媒体设备");
  //           }
  //         }
  //         bluetoothAdapter.closeProfileProxy(profile, proxy);
  //       }

  //       @Override
  //       public void onServiceDisconnected(int profile) {
  //         // 服务断开时的处理
  //         System.out.println("蓝牙服务断开时的处理");
  //       }
  //     }, BluetoothProfile.A2DP);
  //   } else {
  //     System.out.println("蓝牙未开启或设备不支持蓝牙");
  //   }
  // }

  private boolean isDisableAutoPause() {
    return !isRunPlayer || isSendLyricTextEvent;
  }
  private void handleScreenOff() {
    isScreenOff = true;
    if (isDisableAutoPause()) return;
    setTempPause(true);
  }

  private void handleScreenOn() {
    isScreenOff = false;
    if (isDisableAutoPause()) return;
    if (lyricView == null) lyricView = new LyricView(reactAppContext, lyricEvent);
    lyricView.runOnUiThread(() -> {
      handleGetCurrentLyric(lastLine);
      setTempPause(false);
    });
  }

  private void pausePlayer() {
    if (!isRunPlayer || isShowLyricView || isSendLyricTextEvent) return;
    isRunPlayer = false;
    this.pause();
  }

  /**
   * @param extendedLyrics 该时间戳的「扩展歌词」（翻译 / 音译）—— **原样推给 JS**，
   *   `LYRIC_Line_PLAY` 的订阅方（车载 / 状态栏歌词、networkLyric）依赖它，不要改这个语义；
   * @param desktopLyrics  桌面歌词窗口显示的多行内容（原文 + 翻译），见 {@link #buildDesktopLyrics}。
   */
  private void setCurrentLyric(String lyric, ArrayList<String> extendedLyrics, ArrayList<String> desktopLyrics) {
    if (isShowLyricView && !isScreenOff && lyricView != null) {
      lyricView.setLyric(lyric, desktopLyrics);
    }
    if (isSendLyricTextEvent) {
      WritableMap params = Arguments.createMap();
      params.putString("text", lyric);
      params.putArray("extendedLyrics", Arguments.makeNativeArray(extendedLyrics));
      lyricEvent.sendEvent(lyricEvent.LYRIC_Line_PLAY, params);
    }
  }
  private void handleGetCurrentLyric(int lineNum) {
    lastLine = lineNum;
    if (lineNum >= 0 && lineNum < lines.size()) {
      HashMap line = (HashMap) lines.get(lineNum);
      if (line != null) {
        ArrayList<String> extendedLyrics = (ArrayList<String>) line.get("extendedLyrics");
        setCurrentLyric((String) line.get("text"), extendedLyrics, buildDesktopLyrics(lineNum));
        return;
      }
    }
    setCurrentLyric("", new ArrayList<>(0), new ArrayList<>(0));
  }

  /**
   * 组装桌面歌词窗口「当前行之后的显示行」。
   *
   * 桌面歌词的「最大行数」= 窗口里显示几行，内容**只含原文 + 翻译**（音译不参与），所以这里按
   *   [本行翻译, 下一行原文, 下一行翻译, 下一行原文, ...]
   * 的顺序平铺出来，交给 `LyricView.setLyric` 用 `\n` 拼成一整段。
   *
   * ⚠️ 这里**不判断 maxLineNum**，三个理由：
   *   - 行数截断由 `LyricView.setLyric` 的 `maxLineNum - 1` 负责（本数组是「当前行之外的额外行」）；
   *   - 「使用单行歌词」由 `LyricView.setLyric` 的 `!isSingleLine` 守卫吃掉 —— 单行模式用
   *     `LyricTextView` 自绘单行，把含 `\n` 的文本传进去只会画成乱码；
   *   - 但长度要**覆盖滑块的整个量程**（设置页 `MaxLineNum.tsx` 是 1~8 行）：太短的话用户把行数
   *     调大后当前这句不会立刻多出行来，得等下一句 —— 看起来就像「没生效」。
   *
   * ⚠️ 翻译取的是 `line.get("translation")`（解析期按时间戳写进去的那一份），**不能取
   * `extendedLyrics.get(0)`**：某一行没有翻译时那一位会被整段跳过，下标会整体错位（取到音译）。
   */
  private ArrayList<String> buildDesktopLyrics(int lineNum) {
    ArrayList<String> result = new ArrayList<>(MAX_DESKTOP_LINES);
    HashMap line = (HashMap) lines.get(lineNum);
    if (line != null && isShowTranslation) {
      String translation = (String) line.get("translation");
      if (translation != null && translation.length() > 0) result.add(translation);
    }
    for (int i = lineNum + 1; i < lines.size() && result.size() < MAX_DESKTOP_LINES; i++) {
      HashMap next = (HashMap) lines.get(i);
      if (next == null) continue;
      String text = (String) next.get("text");
      if (text != null && text.length() > 0 && result.size() < MAX_DESKTOP_LINES) result.add(text);
      if (!isShowTranslation) continue;
      String translation = (String) next.get("translation");
      if (translation != null && translation.length() > 0 && result.size() < MAX_DESKTOP_LINES) {
        result.add(translation);
      }
    }
    return result;
  }

  public void setSendLyricTextEvent(boolean isSend) {
    if (isSendLyricTextEvent == isSend) return;
    isSendLyricTextEvent = isSend;
    if (isSend) {
      if (lyricEvent == null) lyricEvent = new LyricEvent(reactAppContext);
      isRunPlayer = true;
    } else {
      pausePlayer();
    }
  }

  public void showDesktopLyric(Bundle options, Promise promise) {
    if (isShowLyricView) return;
    if (lyricEvent == null) lyricEvent = new LyricEvent(reactAppContext);
    isShowLyricView = true;
    if (lyricView == null) lyricView = new LyricView(reactAppContext, lyricEvent);
    try {
      lyricView.showLyricView(options);
    } catch (Exception e) {
      promise.reject(e);
      Log.e("Lyric", e.getMessage());
      return;
    }
    isRunPlayer = true;
    promise.resolve(null);
  }

  public void hideDesktopLyric() {
    if (!isShowLyricView) return;
    isShowLyricView = false;
    pausePlayer();
    if (lyricView != null) {
      lyricView.destroy();
      lyricView = null;
    }
  }

  private void refreshLyric() {
    if (!isRunPlayer) return;
    ArrayList<String> extendedLyrics = new ArrayList<>(2);
    // 顺序决定「哪一项是翻译」——桌面歌词多行要按行号取翻译（见 buildDesktopLyrics），
    // 所以先翻译后音译；没有翻译时置 -1，免得把音译当成翻译。
    translationIndex = -1;
    if (isShowTranslation && !"".equals(translationText)) {
      translationIndex = extendedLyrics.size();
      extendedLyrics.add(translationText);
    }
    if (isShowRoma && !"".equals(romaLyricText)) extendedLyrics.add(romaLyricText);
    super.setLyric(lyricText, extendedLyrics);
  }

  public void setLyric(String lyric, String translation, String romaLyric, String wordLyric) {
    lyricText = lyric;
    translationText = translation;
    romaLyricText = romaLyric;
    wordLyricText = wordLyric == null ? "" : wordLyric;
    refreshLyric();
  }

  @Override
  public void onSetLyric(List lines) {
    this.lines = lines;
    handleGetCurrentLyric(-1);
    // for (int i = 0; i < lines.size(); i++) {
    //   HashMap line = (HashMap) lines.get(i);
    //   Log.d("Lyric", "onSetLyric: " +(String) line.get("text") + " " + line.get("extendedLyrics"));
    // }
  }

  @Override
  public void onPlay(int lineNum) {
    handleGetCurrentLyric(lineNum);
    // Log.d("Lyric", lineNum + " " + text + " " + (String) line.get("translation"));
  }

  public void pauseLyric() {
    pause();
    if (!isRunPlayer) return;
    handleGetCurrentLyric(-1);
  }

  public void lockLyric() {
    if (lyricView == null) return;
    lyricView.lockView();
  }

  public void unlockLyric() {
    if (lyricView == null) return;
    lyricView.unlockView();
  }

  public void setMaxLineNum(int maxLineNum) {
    if (lyricView == null) return;
    lyricView.setMaxLineNum(maxLineNum);
  }

  public void setWidth(int width) {
    if (lyricView == null) return;
    lyricView.setWidth(width);
  }

  public void setSingleLine(boolean singleLine) {
    if (lyricView == null) return;
    lyricView.setSingleLine(singleLine);
  }

  public void setShowToggleAnima(boolean showToggleAnima) {
    if (lyricView == null) return;
    lyricView.setShowToggleAnima(showToggleAnima);
  }

  public void toggleTranslation(boolean isShowTranslation) {
    this.isShowTranslation = isShowTranslation;
    refreshLyric();
  }

  public void toggleRoma(boolean isShowRoma) {
    this.isShowRoma = isShowRoma;
    refreshLyric();
  }

  public void setPlayedColor(String unplayColor, String playedColor, String shadowColor) {
    if (lyricView == null) return;
    lyricView.setColor(unplayColor, playedColor, shadowColor);
  }

  public void setAlpha(float alpha) {
    if (lyricView == null) return;
    lyricView.setAlpha(alpha);
  }

  public void setTextSize(float size) {
    if (lyricView == null) return;
    lyricView.setTextSize(size);
  }

  public void setLyricTextPosition(String positionX, String positionY) {
    if (lyricView == null) return;
    lyricView.setLyricTextPosition(positionX, positionY);
  }
}
