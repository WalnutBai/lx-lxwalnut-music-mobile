package com.lxwalnut.music.mobile.liquidglass;

import android.content.Context;
import android.content.res.Resources;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.RuntimeShader;
import android.graphics.Shader;
import android.os.Build;
import android.view.View;
import android.view.ViewTreeObserver;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.RequiresApi;

import com.facebook.react.ReactRootView;
import com.facebook.react.views.view.ReactViewGroup;
import com.lxwalnut.music.mobile.R;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

public class LiquidGlassView extends ReactViewGroup {

  private static final String UNIFORM_SIZE = "size";
  private static final String UNIFORM_OFFSET = "offset";
  private static final String UNIFORM_CORNER_RADII = "cornerRadii";
  private static final String UNIFORM_REFRACTION_HEIGHT = "refractionHeight";
  private static final String UNIFORM_REFRACTION_AMOUNT = "refractionAmount";
  private static final String UNIFORM_DEPTH_EFFECT = "depthEffect";
  private static final String UNIFORM_CHROMATIC_ABERRATION = "chromaticAberration";
  private static final String UNIFORM_CONTRAST = "contrast";
  private static final String UNIFORM_WHITE_POINT = "whitePoint";
  private static final String UNIFORM_CHROMA_MULTIPLIER = "chromaMultiplier";
  private static final String UNIFORM_TINT_COLOR = "tintColor";
  private static final String UNIFORM_TINT_ALPHA = "tintAlpha";

  private static final float DEFAULT_DEPTH_EFFECT = 0.3f;
  private static final String TAG = "LiquidGlassView";
  private static final long LOOKUP_LOG_INTERVAL_MS = 1000L;

  private final int[] sourceLocation = new int[2];
  private final int[] glassLocation = new int[2];

  @Nullable
  private String sourceNativeId;
  @Nullable
  private View sourceView;
  private long lastLookupLogMs;

  @Nullable
  private RenderNode contentNode;
  @Nullable
  private RuntimeShader shader;
  @Nullable
  private RenderEffect blurEffect;
  @Nullable
  private RenderEffect chainEffect;
  private float lastBlurRadius = Float.NaN;
  private long lastBlurAt;


  private static final float MAX_BLUR_RADIUS = 50f;
  private static final float MIN_BLUR_RADIUS = 0.01f;

  private boolean invalidatePending = false;
  @Nullable
  private ViewTreeObserver preDrawObserver;
  private final ViewTreeObserver.OnPreDrawListener preDrawListener =
      new ViewTreeObserver.OnPreDrawListener() {
        @Override
        public boolean onPreDraw() {
          requestRedraw();
          return true;
        }
      };

  private float cornerRadiusPx;
  private float refractionHeightPx;
  private float refractionAmountPx;
  private float blurRadius;
  private float dispersion;
  private float tintAlpha;
  private float glassAlpha = 1f;
  private float tintR = 1f;
  private float tintG = 1f;
  private float tintB = 1f;
  private float highlightAlpha;
  private float highlightWidthPx;
  private float shadowAlpha;
  private float shadowBlurPx;
  private float shadowOffsetYPx;
  private float edgeMarginPx;

  public LiquidGlassView(@SuppressWarnings("unused") Context context) {
    super(context);
    setWillNotDraw(false);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      setLayerType(LAYER_TYPE_HARDWARE, null);
      contentNode = new RenderNode("AndroidLiquidGlassView");
      try {
        shader = new RuntimeShader(loadShaderSource(getResources()));
      } catch (Exception error) {
        shader = null;
        contentNode = null;
        android.util.Log.e(TAG, "load shader failed", error);
      }
    }
  }

  public void setSourceNativeId(@Nullable String nativeId) {
    sourceNativeId = nativeId;
    sourceView = null;
    invalidate();
  }

  private static final float REFRACTION_HEIGHT_MIN_DP = 12f;
  private static final float REFRACTION_HEIGHT_MAX_DP = 50f;
  private static final float REFRACTION_OFFSET_MIN_DP = 20f;
  private static final float REFRACTION_OFFSET_MAX_DP = 120f;
  private static final float CORNER_RADIUS_FALLBACK_CAP_DP = 99f;

  private static float dpToPx(float dp) {
    return com.facebook.react.uimanager.PixelUtil.toPixelFromDIP(dp);
  }

  public void setCornerRadius(float radiusPx) {
    float cap = getHeight() > 0 ? getHeight() / 2f : dpToPx(CORNER_RADIUS_FALLBACK_CAP_DP);
    cornerRadiusPx = Math.max(0f, Math.min(radiusPx, cap));
    applyOutline();
  }

  public void setRefractionHeight(float heightPx) {
    refractionHeightPx = Math.max(dpToPx(REFRACTION_HEIGHT_MIN_DP),
        Math.min(dpToPx(REFRACTION_HEIGHT_MAX_DP), heightPx));
    requestRedraw();
  }

  public void setRefractionOffset(float offsetPx) {
    refractionAmountPx = Math.max(dpToPx(REFRACTION_OFFSET_MIN_DP),
        Math.min(dpToPx(REFRACTION_OFFSET_MAX_DP), offsetPx));
    requestRedraw();
  }

  public void setBlurRadius(float radius) {
    blurRadius = Math.max(MIN_BLUR_RADIUS, Math.min(MAX_BLUR_RADIUS, radius));
    requestRedraw();
  }

  public void setDispersion(float value) {
    dispersion = value;
    requestRedraw();
  }

  public void setTintAlpha(float value) {
    tintAlpha = value;
    requestRedraw();
  }

  public void setGlassAlpha(float value) {
    glassAlpha = value;
    requestRedraw();
  }

  public void setTintColor(int color) {
    tintR = android.graphics.Color.red(color) / 255f;
    tintG = android.graphics.Color.green(color) / 255f;
    tintB = android.graphics.Color.blue(color) / 255f;
    requestRedraw();
  }

  public void setHighlightAlpha(float value) {
    highlightAlpha = value;
    requestRedraw();
  }

  public void setHighlightWidth(float widthPx) {
    highlightWidthPx = widthPx;
    requestRedraw();
  }

  public void setShadowAlpha(float value) {
    shadowAlpha = value;
    requestRedraw();
  }

  public void setShadowBlur(float radiusPx) {
    shadowBlurPx = radiusPx;
    requestRedraw();
  }

  public void setShadowOffsetY(float offsetPx) {
    shadowOffsetYPx = offsetPx;
    requestRedraw();
  }

  public void setEdgeMargin(float marginPx) {
    edgeMarginPx = marginPx;
    requestRedraw();
  }

  @Override
  protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
    super.onSizeChanged(width, height, oldWidth, oldHeight);
  }

  @Override
  protected void onAttachedToWindow() {
    super.onAttachedToWindow();
    requestRedraw();
  }

  @Override
  protected void onDetachedFromWindow() {
    super.onDetachedFromWindow();
    release();
  }

  public void release() {
    detachPreDrawListener();
    if (contentNode != null) {
      contentNode.setRenderEffect(null);
    }
    blurEffect = null;
    chainEffect = null;
    sourceView = null;
  }

  private void requestRedraw() {
    if (invalidatePending) return;
    invalidatePending = true;
    postInvalidateOnAnimation();
  }

  private void attachPreDrawListener(@NonNull View source) {
    ViewTreeObserver observer = source.getViewTreeObserver();
    if (!observer.isAlive() || observer == preDrawObserver) return;
    detachPreDrawListener();
    preDrawObserver = observer;
    observer.addOnPreDrawListener(preDrawListener);
  }

  private void detachPreDrawListener() {
    ViewTreeObserver observer = preDrawObserver;
    if (observer != null) {
      if (observer.isAlive()) {
        observer.removeOnPreDrawListener(preDrawListener);
      }
      preDrawObserver = null;
    }
  }

  @Override
  protected void onDraw(@NonNull Canvas canvas) {
    super.onDraw(canvas);
    invalidatePending = false;
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
    if (contentNode == null || shader == null) return;
    if (!canvas.isHardwareAccelerated()) return;
    if (getWidth() == 0 || getHeight() == 0) return;
    if (sourceView == null && sourceNativeId != null) {
      sourceView = lookupSource();
      if (sourceView != null) {
        attachPreDrawListener(sourceView);
      }
    }
    View source = sourceView;
    if (source == null || source.getWidth() == 0 || source.getHeight() == 0) {
      drawTintFallback(canvas);
      postInvalidateDelayed(200L);
      return;
    }
    if (isAncestorOfSelf(source)) return;

    recordSource(source);
    applyUniforms();
    canvas.drawRenderNode(contentNode);
  }

  private void drawTintFallback(@NonNull Canvas canvas) {
    if (tintAlpha <= 0f) return;
    float alpha = Math.min(1f, tintAlpha);
    Paint paint = new Paint();
    paint.setAntiAlias(true);
    paint.setColor(android.graphics.Color.argb(
        Math.round(alpha * 255f),
        Math.round(tintR * 255f),
        Math.round(tintG * 255f),
        Math.round(tintB * 255f)));
    float m = edgeMarginPx;
    RectF glassRect = new RectF(m, m, getWidth() - m, getHeight() - m);
    canvas.drawRoundRect(glassRect, cornerRadiusPx, cornerRadiusPx, paint);
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private void recordSource(@NonNull View source) {
    RenderNode node = contentNode;
    if (node == null) return;
    node.setPosition(0, 0, source.getWidth(), source.getHeight());
    Canvas recordingCanvas = node.beginRecording(source.getWidth(), source.getHeight());
    try {
      source.getLocationInWindow(sourceLocation);
      getLocationInWindow(glassLocation);
      float dx = glassLocation[0] - sourceLocation[0];
      float dy = glassLocation[1] - sourceLocation[1];
      recordingCanvas.translate(-dx, -dy);
      source.draw(recordingCanvas);
    } catch (Exception error) {
      android.util.Log.w(TAG, "record source failed: " + error);
    } finally {
      node.endRecording();
    }
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private void applyUniforms() {
    RuntimeShader activeShader = shader;
    RenderNode node = contentNode;
    if (activeShader == null || node == null) return;
    activeShader.setFloatUniform(UNIFORM_SIZE, new float[]{getWidth(), getHeight()});
    activeShader.setFloatUniform(UNIFORM_OFFSET, new float[]{0f, 0f});
    activeShader.setFloatUniform(UNIFORM_CORNER_RADII,
        new float[]{cornerRadiusPx, cornerRadiusPx, cornerRadiusPx, cornerRadiusPx});
    activeShader.setFloatUniform(UNIFORM_REFRACTION_HEIGHT, refractionHeightPx);
    activeShader.setFloatUniform(UNIFORM_REFRACTION_AMOUNT, refractionAmountPx);
    activeShader.setFloatUniform(UNIFORM_DEPTH_EFFECT, DEFAULT_DEPTH_EFFECT);
    activeShader.setFloatUniform(UNIFORM_CHROMATIC_ABERRATION, dispersion);
    activeShader.setFloatUniform(UNIFORM_CONTRAST, 0f);
    activeShader.setFloatUniform(UNIFORM_WHITE_POINT, 0f);
    activeShader.setFloatUniform(UNIFORM_CHROMA_MULTIPLIER, 1f);
    activeShader.setFloatUniform(UNIFORM_TINT_COLOR, new float[]{tintR, tintG, tintB});
    activeShader.setFloatUniform(UNIFORM_TINT_ALPHA, tintAlpha);
    activeShader.setFloatUniform("glassAlpha", glassAlpha);
    activeShader.setFloatUniform("highlightAlpha", highlightAlpha);
    activeShader.setFloatUniform("highlightWidth", highlightWidthPx);
    activeShader.setFloatUniform("shadowAlpha", shadowAlpha);
    activeShader.setFloatUniform("shadowBlur", shadowBlurPx);
    activeShader.setFloatUniform("shadowOffsetY", shadowOffsetYPx);
    activeShader.setFloatUniform("edgeMargin", edgeMarginPx);

    boolean wantBlur = blurRadius > 0.01f;
    long now = android.os.SystemClock.elapsedRealtime();
    if (wantBlur && (blurEffect == null
        || Math.abs(blurRadius - lastBlurRadius) > 0.3f
        || now - lastBlurAt > 120L)) {
      try {
        blurEffect = RenderEffect.createBlurEffect(blurRadius, blurRadius, Shader.TileMode.CLAMP);
        lastBlurRadius = blurRadius;
        lastBlurAt = now;
      } catch (Exception error) {
        android.util.Log.w(TAG, "create blur effect failed: " + error);
        blurEffect = null;
      }
    } else if (!wantBlur && blurEffect != null) {
      blurEffect = null;
    }

    try {
      RenderEffect shaderEffect =
          RenderEffect.createRuntimeShaderEffect(activeShader, "content");
      chainEffect = (wantBlur && blurEffect != null)
          ? RenderEffect.createChainEffect(shaderEffect, blurEffect)
          : shaderEffect;
      node.setRenderEffect(chainEffect);
    } catch (Exception error) {
      android.util.Log.w(TAG, "create effect chain failed: " + error);
      chainEffect = null;
    }
  }

  private void applyOutline() {
    setClipToOutline(false);
  }

  @Nullable
  private View lookupSource() {
    String nativeId = sourceNativeId;
    if (nativeId == null) return null;
    try {
      View root = getRootView();
      if (root == null) return null;
      View found = com.facebook.react.uimanager.util.ReactFindViewUtil.findView(root, nativeId);
      if (found == null) {
        logLookupMiss("not-found");
        return null;
      }
      View selfRoot = reactRootOf(this);
      View sourceRoot = reactRootOf(found);
      if (selfRoot != null && sourceRoot != null && selfRoot != sourceRoot) {
        logLookupMiss("cross-screen");
        return null;
      }
      if (com.lxwalnut.music.mobile.BuildConfig.DEBUG && hasDuplicateNativeId(root, nativeId)) {
        logDuplicateNativeId();
      }
      return found;
    } catch (Exception error) {
      android.util.Log.w(TAG, "lookup source failed: " + error);
      return null;
    }
  }

  @Nullable
  private static View reactRootOf(@Nullable View view) {
    View current = view;
    while (current != null) {
      if (current instanceof ReactRootView) return current;
      Object parent = current.getParent();
      current = parent instanceof View ? (View) parent : null;
    }
    return null;
  }

  private void logLookupMiss(@NonNull String reason) {
    if (!com.lxwalnut.music.mobile.BuildConfig.DEBUG) return;
    long now = android.os.SystemClock.elapsedRealtime();
    if (now - lastLookupLogMs < LOOKUP_LOG_INTERVAL_MS) return;
    lastLookupLogMs = now;
    android.util.Log.d(TAG, "lookupSource(" + sourceNativeId + ") -> " + reason
        + "，回落底色，200ms 后重试");
  }

  private static boolean hasDuplicateNativeId(@NonNull View root, @NonNull String nativeId) {
    int[] found = new int[]{0};
    countNativeId(root, nativeId, found);
    return found[0] > 1;
  }

  private static void countNativeId(@NonNull View view, @NonNull String nativeId, @NonNull int[] found) {
    if (found[0] > 1) return;
    Object tag = view.getTag(com.facebook.react.R.id.view_tag_native_id);
    if (tag instanceof String && nativeId.equals(tag)) found[0]++;
    if (found[0] > 1 || !(view instanceof android.view.ViewGroup)) return;
    android.view.ViewGroup group = (android.view.ViewGroup) view;
    for (int i = 0; i < group.getChildCount(); i++) {
      countNativeId(group.getChildAt(i), nativeId, found);
      if (found[0] > 1) return;
    }
  }

  private void logDuplicateNativeId() {
    if (!com.lxwalnut.music.mobile.BuildConfig.DEBUG) return;
    long now = android.os.SystemClock.elapsedRealtime();
    if (now - lastLookupLogMs < LOOKUP_LOG_INTERVAL_MS) return;
    lastLookupLogMs = now;
    android.util.Log.w(TAG, "lookupSource(" + sourceNativeId
        + ") -> dup-nativeid：同一棵树里有多个视图共用这个 nativeID，findView 只取第一个"
        + "（深度优先、命中即返回）。折射可能采到了别的那份，请把 id 收敛到唯一实例。");
  }

  private boolean isAncestorOfSelf(@NonNull View candidate) {
    View current = this;
    while (current != null) {
      if (current == candidate) return true;
      Object parent = current.getParent();
      current = parent instanceof View ? (View) parent : null;
    }
    return false;
  }

  @NonNull
  private static String loadShaderSource(Resources resources) throws IOException {
    try (InputStream inputStream = resources.openRawResource(R.raw.liquid_glass_shader)) {
      StringBuilder builder = new StringBuilder();
      try (BufferedReader reader = new BufferedReader(
          new InputStreamReader(inputStream, StandardCharsets.UTF_8))) {
        String line;
        while ((line = reader.readLine()) != null) {
          builder.append(line).append('\n');
        }
      }
      return builder.toString();
    }
  }
}
