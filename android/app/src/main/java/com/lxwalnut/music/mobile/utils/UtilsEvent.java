package com.lxwalnut.music.mobile.utils;

import android.util.Log;

import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

public class UtilsEvent {
  final String SCREEN_STATE = "screen-state";
  final String SCREEN_SIZE_CHANGED = "screen-size-changed";
  final String XIAOAI_SEEK_LOG = "xiaoai-seek-log";
  final String BOTTOM_INSET_CHANGED = "bottom-inset-changed";
  // 投屏/车机显示环境发生变化时通知 JS 重新判定车机模式。
  final String DISPLAY_ENVIRONMENT_CHANGED = "display-environment-changed";

  private final ReactApplicationContext reactContext;
  UtilsEvent(ReactApplicationContext reactContext) { this.reactContext = reactContext; }

  public void sendEvent(String eventName, @Nullable WritableMap params) {
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
      .emit(eventName, params);
  }

  public void sendBottomInset(int px) {
    WritableMap params = Arguments.createMap();
    params.putInt("px", px);
    sendEvent(BOTTOM_INSET_CHANGED, params);
  }

  /** 通知 JS 显示环境（UiMode / 外屏 / 投屏）可能变化，携带触发原因便于日志排查。 */
  public void sendDisplayEnvironmentChanged(String reason) {
    WritableMap params = Arguments.createMap();
    params.putString("reason", reason == null ? "unknown" : reason);
    params.putDouble("timestamp", System.currentTimeMillis());
    sendEvent(DISPLAY_ENVIRONMENT_CHANGED, params);
  }
}
