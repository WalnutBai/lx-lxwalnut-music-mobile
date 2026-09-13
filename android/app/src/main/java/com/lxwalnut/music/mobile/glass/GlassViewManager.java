package com.lxwalnut.music.mobile.glass;

import android.view.View;
import android.view.ViewGroup;

import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.UIManagerModule;
import com.facebook.react.uimanager.annotations.ReactProp;
import com.facebook.react.bridge.ReactContext;
import com.facebook.react.uimanager.ReactRootView;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ViewManager;

import androidx.annotation.Nullable;

import com.qmdeve.liquidglass.widget.LiquidGlassView;

/**
 * React Native bridge for the QmDeve AndroidLiquidGlassView engine.
 *
 * <p>The glass samples a "source" view that sits behind it (refracted / blurred through the
 * lens). The source is resolved from the RN native tag passed via {@code sourceNativeId};
 * when empty it falls back to the enclosing {@link ReactRootView} so the bar refracts the
 * content behind it. On devices below API 33 the engine silently no-ops the AGSL pipeline and
 * the view degrades to a plain container (no crash).
 */
public class GlassViewManager extends SimpleViewManager<LiquidGlassView> {
  public static final String REACT_CLASS = "LiquidGlassView";

  @Override
  public String getName() {
    return REACT_CLASS;
  }

  @Override
  protected LiquidGlassView createViewInstance(ThemedReactContext reactContext) {
    LiquidGlassView view = new LiquidGlassView(reactContext);
    // Default: rebind to the nearest ReactRootView whenever the glass is attached, so it
    // refracts whatever content sits behind it. Explicit sourceNativeId overrides this.
    view.setOnAttachListener(() -> view.bind(resolveRoot(reactContext)));
    return view;
  }

  @ReactProp(name = "sourceNativeId")
  public void setSourceNativeId(LiquidGlassView view, @Nullable String nativeId) {
    if (nativeId == null || nativeId.isEmpty()) {
      return;
    }
    view.post(
        () -> {
          ReactRootView root = findRootView(view);
          if (root == null) {
            return;
          }
          View target = root.findViewByReactTag(nativeId);
          if (target instanceof ViewGroup) {
            view.bind((ViewGroup) target);
          }
        });
  }

  @ReactProp(name = "cornerRadius", defaultFloat = 40)
  public void setCornerRadius(LiquidGlassView view, float px) {
    view.setCornerRadius(px);
  }

  @ReactProp(name = "refractionHeight", defaultFloat = 20)
  public void setRefractionHeight(LiquidGlassView view, float px) {
    view.setRefractionHeight(px);
  }

  @ReactProp(name = "refractionOffset", defaultFloat = 70)
  public void setRefractionOffset(LiquidGlassView view, float px) {
    view.setRefractionOffset(px);
  }

  @ReactProp(name = "blurRadius", defaultFloat = 4)
  public void setBlurRadius(LiquidGlassView view, float radius) {
    view.setBlurRadius(radius);
  }

  @ReactProp(name = "dispersion", defaultFloat = 0.5f)
  public void setDispersion(LiquidGlassView view, float dispersion) {
    view.setDispersion(dispersion);
  }

  @ReactProp(name = "tintAlpha", defaultFloat = 0.0f)
  public void setTintAlpha(LiquidGlassView view, float alpha) {
    view.setTintAlpha(alpha);
  }

  @ReactProp(name = "tintColorRed", defaultFloat = 1.0f)
  public void setTintColorRed(LiquidGlassView view, float red) {
    view.setTintColorRed(red);
  }

  @ReactProp(name = "tintColorGreen", defaultFloat = 1.0f)
  public void setTintColorGreen(LiquidGlassView view, float green) {
    view.setTintColorGreen(green);
  }

  @ReactProp(name = "tintColorBlue", defaultFloat = 1.0f)
  public void setTintColorBlue(LiquidGlassView view, float blue) {
    view.setTintColorBlue(blue);
  }

  @ReactProp(name = "touchEffectEnabled", defaultBoolean = true)
  public void setTouchEffectEnabled(LiquidGlassView view, boolean enabled) {
    view.setTouchEffectEnabled(enabled);
  }

  private @Nullable ReactRootView findRootView(View view) {
    View v = view;
    while (v != null) {
      if (v instanceof ReactRootView) {
        return (ReactRootView) v;
      }
      ViewGroup parent = (ViewGroup) v.getParent();
      v = parent;
    }
    // Fallback: the root registered with the UI manager.
    ReactContext ctx = (ReactContext) view.getContext();
    if (ctx != null && ctx.hasActiveCatalystInstance()) {
      try {
        UIManagerModule ui = ctx.getNativeModule(UIManagerModule.class);
        return ui.getReactRootView(ctx.getMainHostToken());
      } catch (Throwable ignored) {
      }
    }
    return null;
  }

  private @Nullable ViewGroup resolveRoot(ReactContext reactContext) {
    ReactRootView root = null;
    if (reactContext != null && reactContext.hasActiveCatalystInstance()) {
      try {
        UIManagerModule ui = reactContext.getNativeModule(UIManagerModule.class);
        root = ui.getReactRootView(reactContext.getMainHostToken());
      } catch (Throwable ignored) {
      }
    }
    if (root instanceof ViewGroup) {
      return (ViewGroup) root;
    }
    return null;
  }
}
