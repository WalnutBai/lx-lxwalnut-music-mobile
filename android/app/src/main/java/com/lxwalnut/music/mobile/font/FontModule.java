package com.lxwalnut.music.mobile.font;

import android.graphics.Typeface;
import android.util.Log;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.common.assets.ReactFontManager;

import java.io.File;

public class FontModule extends ReactContextBaseJavaModule {

  public static final String CUSTOM_FONT_FAMILY = "lx_custom_font";

  private static final String TAG = "LXFont";

  public FontModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "FontModule";
  }

  @ReactMethod
  public void registerFont(String family, String filePath, Promise promise) {
    try {
      File fontFile = new File(filePath);
      if (!fontFile.exists()) {
        Log.e(TAG, "[registerFont] 字体文件不存在: " + filePath);
        promise.reject("FONT_FILE_NOT_FOUND", "字体文件不存在: " + filePath);
        return;
      }
      Typeface typeface = Typeface.createFromFile(fontFile);
      ReactFontManager.getInstance().addCustomFont(family, typeface);
      promise.resolve(true);
    } catch (Exception e) {
      String msg = e.getMessage() == null ? e.toString() : e.getMessage();
      Log.e(TAG, "[registerFont] 注册异常: " + msg, e);
      promise.reject("FONT_REGISTER_FAILED", "字体注册失败: " + msg);
    }
  }

  @ReactMethod
  public void unregisterFont(String family, Promise promise) {
    promise.resolve(true);
  }
}
