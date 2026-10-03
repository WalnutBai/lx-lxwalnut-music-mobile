package com.lxwalnut.music.mobile.liquidglass;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.PixelUtil;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;

/**
 * 液态玻璃视图管理器（RN paper 旧架构，与 LE Music 的 LiquidGlassViewManager 同构）。
 *
 * 单位约定（与 LE 原版的差异见 blurRadius/highlightWidth）：
 * - cornerRadius / refractionHeight / refractionOffset / highlightWidth /
 *   shadowBlur / shadowOffsetY / edgeMargin：JS 传 dp，此处换算为 px
 * - blurRadius：JS 传 dp，此处换算为 px（09-30 修复：原样照搬 LE「不换算」
 *   导致高密度屏上模糊只有 3.7dp，Halcyon 的 6dp 意图完全丢失）
 * - dispersion / tintAlpha / glassAlpha / highlightAlpha / shadowAlpha：JS 传什么用什么，不做换算
 * - tintColor：RN 自动把 '#ffffff' 等颜色串转换为 int（ColorPropConverter），缺省白色
 */
public class LiquidGlassViewManager extends SimpleViewManager<LiquidGlassView> {

  public static final String REACT_CLASS = "LiquidGlassView";

  @NonNull
  @Override
  public String getName() {
    return REACT_CLASS;
  }

  @NonNull
  @Override
  protected LiquidGlassView createViewInstance(@NonNull ThemedReactContext reactContext) {
    return new LiquidGlassView(reactContext);
  }

  @ReactProp(name = "sourceNativeId")
  public void setSourceNativeId(@NonNull LiquidGlassView view, @Nullable String value) {
    view.setSourceNativeId(value);
  }

  @ReactProp(name = "cornerRadius", defaultFloat = 0f)
  public void setCornerRadius(@NonNull LiquidGlassView view, float value) {
    view.setCornerRadius(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "refractionHeight", defaultFloat = 0f)
  public void setRefractionHeight(@NonNull LiquidGlassView view, float value) {
    view.setRefractionHeight(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "refractionOffset", defaultFloat = 0f)
  public void setRefractionOffset(@NonNull LiquidGlassView view, float value) {
    view.setRefractionOffset(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "blurRadius", defaultFloat = 0f)
  public void setBlurRadius(@NonNull LiquidGlassView view, float value) {
    // JS 传 dp，换算 px（RenderEffect.createBlurEffect 接收 px）
    view.setBlurRadius(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "dispersion", defaultFloat = 0f)
  public void setDispersion(@NonNull LiquidGlassView view, float value) {
    view.setDispersion(value);
  }

  @ReactProp(name = "tintAlpha", defaultFloat = 0f)
  public void setTintAlpha(@NonNull LiquidGlassView view, float value) {
    view.setTintAlpha(value);
  }

  @ReactProp(name = "tintColor", customType = "Color", defaultInt = -1)
  public void setTintColor(@NonNull LiquidGlassView view, int value) {
    view.setTintColor(value);
  }

  @ReactProp(name = "glassAlpha", defaultFloat = 1f)
  public void setGlassAlpha(@NonNull LiquidGlassView view, float value) {
    view.setGlassAlpha(value);
  }

  @ReactProp(name = "highlightAlpha", defaultFloat = 0f)
  public void setHighlightAlpha(@NonNull LiquidGlassView view, float value) {
    view.setHighlightAlpha(value);
  }

  @ReactProp(name = "highlightWidth", defaultFloat = 0f)
  public void setHighlightWidth(@NonNull LiquidGlassView view, float value) {
    // JS 传 dp，换算 px（边缘描边带宽）
    view.setHighlightWidth(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "shadowAlpha", defaultFloat = 0f)
  public void setShadowAlpha(@NonNull LiquidGlassView view, float value) {
    view.setShadowAlpha(value);
  }

  @ReactProp(name = "shadowBlur", defaultFloat = 0f)
  public void setShadowBlur(@NonNull LiquidGlassView view, float value) {
    // JS 传 dp，换算 px（投影衰减半径）
    view.setShadowBlur(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "shadowOffsetY", defaultFloat = 0f)
  public void setShadowOffsetY(@NonNull LiquidGlassView view, float value) {
    // JS 传 dp，换算 px（投影下移量）
    view.setShadowOffsetY(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "edgeMargin", defaultFloat = 0f)
  public void setEdgeMargin(@NonNull LiquidGlassView view, float value) {
    // JS 传 dp，换算 px（玻璃矩形四周的投影留白）
    view.setEdgeMargin(PixelUtil.toPixelFromDIP(value));
  }

  @Override
  public void onDropViewInstance(@NonNull LiquidGlassView view) {
    super.onDropViewInstance(view);
    // 释放 RenderEffect/RenderNode 引用，避免泄漏
    view.release();
  }
}
