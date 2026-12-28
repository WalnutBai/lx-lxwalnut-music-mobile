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
  final String DISPLAY_ENVIRONMENT_CHANGED = "display-environment-changed";

  private final ReactApplicationContext reactContext;
  UtilsEvent(ReactApplicationContext reactContext) { this.reactContext = reactContext; }

  public void sendEvent(String eventName, @Nullable WritableMap params) {
    if (reactContext == null || !reactContext.hasActiveReactInstance()) return;
    try {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit(eventName, params);
    } catch (Exception e) {
      Log.w("UtilsEvent", "drop event " + eventName, e);
    }
  }

  public void sendBottomInset(int px) {
    WritableMap params = Arguments.createMap();
    params.putInt("px", px);
    sendEvent(BOTTOM_INSET_CHANGED, params);
  }

  /** Notifies JS that the display environment (UiMode / external display / cast) may have changed. */
  public void sendDisplayEnvironmentChanged(String reason) {
    WritableMap params = Arguments.createMap();
    params.putString("reason", reason == null ? "unknown" : reason);
    params.putDouble("timestamp", System.currentTimeMillis());
    sendEvent(DISPLAY_ENVIRONMENT_CHANGED, params);
  }
}
