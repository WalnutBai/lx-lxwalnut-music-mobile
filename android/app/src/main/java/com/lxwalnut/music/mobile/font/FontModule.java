package com.lxwalnut.music.mobile.font;

import android.graphics.Typeface;
import android.util.Log;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.common.assets.ReactFontManager;

import java.io.File;

/**
 * 运行时动态字体注册。
 *
 * RN 内置 fetch/Text 的 fontFamily 由 ReactFontManager 解析：它只会从
 * ① 系统字体 ② assets/fonts 打包字体 ③ 运行时 addCustomFont 注册 三类来源取 Typeface。
 * 用户导入的自定义字体（ttf/otf）位于应用私有目录，前两者都覆盖不到，
 * 因此必须用 {@link ReactFontManager#addCustomFont(String, Typeface)} 在运行时注册，
 * 之后 JS 侧以 fontFamily 名引用即可全局生效（无需重打包）。
 *
 * 注意：注册是进程级的，App 重启后失效，需由 JS 侧在启动时读取设置重新注册
 * （见 core/theme/font.ts 的 initCustomFont）。
 */
public class FontModule extends ReactContextBaseJavaModule {

  /** 全局自定义字体的固定 fontFamily 名（与 JS 侧 core/theme/font.ts 保持一致） */
  public static final String CUSTOM_FONT_FAMILY = "lx_custom_font";

  /** 日志过滤 tag：adb logcat -s LXFont 即可只看字体相关日志 */
  private static final String TAG = "LXFont";

  public FontModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "FontModule";
  }

  /**
   * 注册自定义字体：从文件路径创建 Typeface 并注册到 ReactFontManager。
   * 同一 family 重复注册会覆盖旧字体（导入新字体即替换）。
   *
   * @param family   fontFamily 名（JS 侧 fontFamily 引用时使用）
   * @param filePath 字体文件绝对路径（ttf/otf）
   */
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

  /**
   * 移除已注册的自定义字体。
   *
   * ⚠️ 不要用 ReactFontManager#setTypeface 覆盖为系统字体！
   * setTypeface 写入的是「带样式」的缓存表（mTypefaceCache），该表在 getTypeface 时
   * 优先级高于 addCustomFont 注册的 mCustomTypefaceCache；一旦写入，之后再 registerFont
   * 同名注册新字体也会被旧缓存命中，导致「移除后重新导入字体不生效」。
   * 正确做法：JS 侧在移除字体后不再以该 fontFamily 引用（theme['font-family'] 清空 →
   * Text 不传 fontFamily → 走系统默认），残留的 mCustomTypefaceCache 条目会在下次
   * registerFont 同名覆盖时被替换，无副作用。因此本方法只需保持接口存在，不做任何缓存写入。
   */
  @ReactMethod
  public void unregisterFont(String family, Promise promise) {
    promise.resolve(true);
  }
}
