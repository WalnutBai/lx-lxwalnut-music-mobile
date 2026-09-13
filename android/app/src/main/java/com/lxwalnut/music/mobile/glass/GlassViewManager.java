package com.lxwalnut.music.mobile.glass;

import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;

import com.facebook.react.ReactRootView;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;
import com.facebook.react.uimanager.SimpleViewManager;

import androidx.annotation.Nullable;

import com.qmdeve.liquidglass.widget.LiquidGlassView;

/**
 * React Native bridge for the QmDeve AndroidLiquidGlassView engine.
 *
 * <p>The glass refracts / blurs a "source" view that sits behind it. {@code sourceNativeId} is the
 * React native tag (as a string) of the backing view to sample. Passing an empty string makes the
 * manager bind to the enclosing {@link ReactRootView} (the whole app screen behind the bar), which
 * is how the production build samples its backdrop.
 *
 * <p>The engine only builds its AGSL refraction pipeline on API 33+; on older devices the view
 * degrades to a plain container without crashing.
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
    // Default: sample the whole RN content tree (the ReactRootView's root view group),
    // so the glass refracts everything drawn behind the bar. Posted until the view is
    // attached and the RN tree is ready.
    view.post(
        () -> {
          ReactRootView root = findRoot(view);
          if (root != null && root.getRootViewGroup() != null) {
            view.bind(root.getRootViewGroup());
          }
        });
    return view;
  }

  /**
   * Reserved for a per-instance backdrop override. The MVP always samples the RN root tree
   * (see {@link #createViewInstance}); keep the prop declared so JS callers may pass it without
   * an "unknown prop" warning. A tag-specific source is a future enhancement.
   */
  @ReactProp(name = "sourceNativeId")
  public void setSourceNativeId(LiquidGlassView view, @Nullable String nativeId) {
    // no-op in MVP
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

  // Climb the native view tree up to the hosting ReactRootView.
  private @Nullable ReactRootView findRoot(View view) {
    View v = view;
    while (v != null) {
      if (v instanceof ReactRootView) {
        return (ReactRootView) v;
      }
      ViewParent p = v.getParent();
      v = p instanceof View ? (View) p : null;
    }
    return null;
  }
}
