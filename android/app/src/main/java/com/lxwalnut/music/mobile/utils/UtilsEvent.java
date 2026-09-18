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
  /** 底部安全区域（系统导航栏 / 手势提示条）高度变化，payload: { px: number } 物理像素 */
  final String BOTTOM_INSET_CHANGED = "bottom-inset-changed";

  private final ReactApplicationContext reactContext;
  UtilsEvent(ReactApplicationContext reactContext) { this.reactContext = reactContext; }

  public void sendEvent(String eventName, @Nullable WritableMap params) {
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
      .emit(eventName, params);
  }

  /**
   * 上报底部安全区域高度（物理像素）。
   * JS 侧据此实时刷新播放条 / 浮动栏的底部留白，避免系统栏显隐后留白不同步。
   */
  public void sendBottomInset(int px) {
    WritableMap params = Arguments.createMap();
    params.putInt("px", px);
    sendEvent(BOTTOM_INSET_CHANGED, params);
  }
}
