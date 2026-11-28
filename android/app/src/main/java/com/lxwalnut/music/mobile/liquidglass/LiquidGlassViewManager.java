package com.lxwalnut.music.mobile.liquidglass;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.PixelUtil;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;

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
    view.setBlurRadius(value);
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
    view.setHighlightWidth(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "shadowAlpha", defaultFloat = 0f)
  public void setShadowAlpha(@NonNull LiquidGlassView view, float value) {
    view.setShadowAlpha(value);
  }

  @ReactProp(name = "shadowBlur", defaultFloat = 0f)
  public void setShadowBlur(@NonNull LiquidGlassView view, float value) {
    view.setShadowBlur(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "shadowOffsetY", defaultFloat = 0f)
  public void setShadowOffsetY(@NonNull LiquidGlassView view, float value) {
    view.setShadowOffsetY(PixelUtil.toPixelFromDIP(value));
  }

  @ReactProp(name = "edgeMargin", defaultFloat = 0f)
  public void setEdgeMargin(@NonNull LiquidGlassView view, float value) {
    view.setEdgeMargin(PixelUtil.toPixelFromDIP(value));
  }

  @Override
  public void onDropViewInstance(@NonNull LiquidGlassView view) {
    super.onDropViewInstance(view);
    view.release();
  }
}
