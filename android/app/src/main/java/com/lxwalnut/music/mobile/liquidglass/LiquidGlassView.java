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
// R 生成在应用命名空间包下，子包内使用必须显式导入
import com.lxwalnut.music.mobile.R;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/**
 * 液态玻璃视图（真折射 + 色散 + 毛玻璃）。
 *
 * 实现方式逆向自 LE Music 内嵌的开源库 QmDeve/AndroidLiquidGlassView（MIT）：
 * 每帧把「折射源视图」（由 JS 侧 sourceNativeId 指定，必须是本视图的兄弟/旁支节点，
 * 绝不能包含本视图，否则录制会无限递归）绘制进 RenderNode，再通过
 * RenderEffect.createRuntimeShaderEffect 把 AGSL 着色器（res/raw/liquid_glass_shader.txt）
 * 作用在该 RenderNode 上，最后整体绘制到自身画布。
 *
 * 硬性要求 Android 13（API 33，RuntimeShader / createRuntimeShaderEffect），
 * 低版本上本视图不绘制任何内容（由 JS 侧 Platform.Version 门控不挂载）。
 *
 * 与 LE 原版的一处有意差异：LE 在「源视图 preDraw 监听」里录制内容，本实现改为
 * 在自身 onDraw 里录制（本视图挂在源之后，onDraw 时源必然已画完，内容同样新鲜），
 * 省掉监听器挂载/卸载与弱引用管理，行为等价。
 */
public class LiquidGlassView extends ReactViewGroup {

  // 着色器 uniform 名（与 liquid_glass_shader.txt 一一对应）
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

  // LE 库的默认值：depthEffect=0.3（向心梯度权重），其余后处理参数保持中性（不改观感）
  private static final float DEFAULT_DEPTH_EFFECT = 0.3f;
  private static final String TAG = "LiquidGlassView";
  /** 取源失败日志的限流窗口：兜底路径每 200ms 重试，不限流会刷屏。 */
  private static final long LOOKUP_LOG_INTERVAL_MS = 1000L;

  private final int[] sourceLocation = new int[2];
  private final int[] glassLocation = new int[2];

  @Nullable
  private String sourceNativeId;
  @Nullable
  private View sourceView;
  /** 取源失败日志的限流时刻（`SystemClock.elapsedRealtime`，单调，不受系统改时间影响）。 */
  private long lastLookupLogMs;

  // 以下渲染资产仅 API 33+ 创建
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

  /*
    效果链重建策略（2026-10-30 按上游对齐后改写）。

    上一版：只改 uniform、复用同一个 RenderEffect 链对象，用 effectsDirty 脏标记
    控制「参数变了才重建」。当时的现象是调滑条无反应、要换预设（触发 blur 重建）才生效，
    归因写成「仅更新 uniform 时 GPU 侧不应用新值」——该归因未上机验证，不成立为结论。

    上游根本不这么做：LE 的 C1/o.d（classes2_dump.txt:32627-32681）每次装配都
    重新 createRuntimeShaderEffect("content")、需要时 createChainEffect，最后无条件
    setRenderEffect；只有 blur effect 带缓存（|Δblur| ≤ 0.3 且间隔 ≤ 120ms 才复用，
    见 classes2_dump.txt:32598「#float 0.3」、:32605「#int 120」）。

    现在照上游做：shader effect 每帧新建。这样「改了参数看不出来」只剩「值/单位不对」
    或「根本没进 GPU」两种解释，不再有三态归因。effectsDirty 脏标记随之删除。
  */

  /*
    模糊半径口径（2026-10-03 逆向 LE Music 1.3.9 后对齐）。

    LE 原版（E1/c.setBlurRadius）：钳制在 [0.01, 50]，raw px 直传 createBlurEffect，
    其 JS 只传 8*effect（≈8px）。实测半径超过约 25px 后模糊不再增强
    （请求 104px 时观感≈没模糊）——大半径不是正确方向，LE 的「看不清」
    主要靠 tint 白雾（0.46/0.58）+ 大位移折射（52dp）+ 色散（0.28），见 JS 预设。
    录制管线保持与 LE 一致：源视图 1:1 全量录进源尺寸节点，无降采样
    （降采样两版均翻车：坐标/画布稍有不对就整块透明或错位）。
  */
  private static final float MAX_BLUR_RADIUS = 50f;
  private static final float MIN_BLUR_RADIUS = 0.01f;

  /*
    重绘驱动（LE 原版在「源视图 preDraw」里录制，本实现等价地用它驱动自身重绘）。

    为什么必须有：Android 只在视图 invalidate 后才重画它。玻璃首帧绘制时源内容往往还没
    布局完成（宽高为 0）或还没创建，那一次 onDraw 会直接 return；此后若没有任何东西
    invalidate 玻璃视图，它就再也不会重画 —— 表现为「开关开了但完全没效果」。
    所以监听源的 preDraw：源每画一帧，玻璃就跟着重画一帧。
  */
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

  // JS 侧配置（px 单位由 ViewManager 换算后写入）
  private float cornerRadiusPx;
  private float refractionHeightPx;
  private float refractionAmountPx;
  private float blurRadius;
  private float dispersion;
  private float tintAlpha;
  // 玻璃本体整体透明度（与外投影 shadowAlpha 解耦）
  private float glassAlpha = 1f;
  private float tintR = 1f;
  private float tintG = 1f;
  private float tintB = 1f;
  // Kyant Highlight.Default：边缘高光强度与描边带宽（px，JS 传 dp 由 ViewManager 换算）
  private float highlightAlpha;
  private float highlightWidthPx;
  // Kyant Shadow.Default 外投影（px，JS 传 dp 由 ViewManager 换算）
  private float shadowAlpha;
  private float shadowBlurPx;
  private float shadowOffsetYPx;
  // 玻璃矩形相对视图四周的内缩留白（画投影用，px）
  private float edgeMarginPx;

  public LiquidGlassView(@SuppressWarnings("unused") Context context) {
    super(context);
    setWillNotDraw(false);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      // 硬件层：RenderNode/RenderEffect 链路需要（与 blur 模块同款做法）
      setLayerType(LAYER_TYPE_HARDWARE, null);
      contentNode = new RenderNode("AndroidLiquidGlassView");
      try {
        shader = new RuntimeShader(loadShaderSource(getResources()));
      } catch (Exception error) {
        // 着色器加载失败时退化为不渲染（玻璃层透明），不影响 App 其余功能
        shader = null;
        contentNode = null;
        android.util.Log.e(TAG, "load shader failed", error);
      }
    }
  }

  public void setSourceNativeId(@Nullable String nativeId) {
    sourceNativeId = nativeId;
    // id 变更后强制重新查找（视图树可能还没挂载，首帧 onDraw 会再试）
    sourceView = null;
    invalidate();
  }

  /*
    三条钳制（2026-10-30 按上游 E1/c 的 setter 补，此前我们一条都没有）。

    上游值链路已核实：RN ViewManager 先用 PixelUtil（混淆名 x.d，定义见
    classes2_dump.txt:383949-383955 = TypedValue.applyDimension(DIP,…)）把 prop 换成 px，
    再由 E1/c 的 setter 用 dpToPx 常量当上下界钳制 —— 入参只换算一次，没有二次折算：

    - E1/c.setCornerRadius（classes2_dump.txt:48201-48224）：
      max(0, min(入参, 视高>0 ? 视高/2 : dpToPx(99)))
    - E1/c.setRefractionHeight（:48387-48404）：入参钳到 [dpToPx(12), dpToPx(50)]
      （常量 #4140=12.0 见 :48390、#4248=50.0 见 :48395）
    - E1/c.setRefractionOffset（:48454-48472）：入参钳到 [dpToPx(20), dpToPx(120)]
      （常量 #41a0=20.0 见 :48457、#42f0=120.0 见 :48462）

    默认档（16dp / 52dp / 曲率 ≤ 视高/2）落在区间内，补上不改变任何像素；
    只有接上 effect 连续缩放（0.25~2）后才生效——那时 offset 的下限就是 20dp 而不是 13dp。
  */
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

  /** LE 原版同款：raw px，钳制 [0.01, 50]（见 MAX_BLUR_RADIUS 注释） */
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
    // 节点尺寸由 recordSource 每帧设置（源视图尺寸），这里无需处理
  }

  @Override
  protected void onAttachedToWindow() {
    super.onAttachedToWindow();
    // 挂载后先请求一帧：首帧往往早于源布局完成，靠这一帧补上
    requestRedraw();
  }

  @Override
  protected void onDetachedFromWindow() {
    super.onDetachedFromWindow();
    release();
  }

  /** 释放渲染资产（ViewManager.onDropViewInstance / onDetachedFromWindow 调用） */
  public void release() {
    detachPreDrawListener();
    if (contentNode != null) {
      contentNode.setRenderEffect(null);
    }
    blurEffect = null;
    chainEffect = null;
    sourceView = null;
  }

  /** 请求下一帧重绘（同一帧内重复调用只生效一次，避免自触发死循环） */
  private void requestRedraw() {
    if (invalidatePending) return;
    invalidatePending = true;
    postInvalidateOnAnimation();
  }

  /** 源视图确定后挂 preDraw 监听：源每画一帧，玻璃跟着重画一帧 */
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
      // nativeID 查找在首帧才做：JS 侧源视图与玻璃视图的挂载顺序不保证
      sourceView = lookupSource();
      if (sourceView != null) {
        attachPreDrawListener(sourceView);
      }
    }
    View source = sourceView;
    if (source == null || source.getWidth() == 0 || source.getHeight() == 0) {
      // 源还没出现/没布局：铺兜底底色（避免「玻璃没画 + 胶囊底色被置透明」导致背景消失），
      // 并以低频重试查找，等源就绪后自动转正
      drawTintFallback(canvas);
      postInvalidateDelayed(200L);
      return;
    }
    // 防递归护栏：源绝不能是自己或自己的祖先（正常装配下不可能，仅兜底）
    if (isAncestorOfSelf(source)) return;

    recordSource(source);
    applyUniforms();
    canvas.drawRenderNode(contentNode);
  }

  /** 取源失败时的诊断兜底：只在玻璃矩形内铺底色（视图已向外扩 edgeMargin 留白画投影） */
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

  /**
   * 每帧把源视图绘制进 RenderNode（LE 同款管线，逆向自 LE Music 1.3.9 的 C1/o.g）：
   * 节点尺寸 = 源视图尺寸，1:1 全量录制，玻璃区域平移到录制原点；
   * 玻璃矩形外的内容由玻璃视图的画布边界自然裁掉。
   * ⚠️ 不做任何降采样/缩放绘制（两版实验均翻车：内容铺不满或着色器坐标系错位）。
   */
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
      // 录制失败静默跳过本帧，避免打崩渲染
      android.util.Log.w(TAG, "record source failed: " + error);
    } finally {
      node.endRecording();
    }
  }

  /**
   * 每帧同步 uniform。RuntimeShader 的 uniform 是活值，改完立即生效；
   * RenderEffect 链只在「模糊开关/半径结构变化」时重建，避免每帧分配。
   */
  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private void applyUniforms() {
    RuntimeShader activeShader = shader;
    RenderNode node = contentNode;
    if (activeShader == null || node == null) return;
    activeShader.setFloatUniform(UNIFORM_SIZE, new float[]{getWidth(), getHeight()});
    // LE 原版 offset 恒为 0：录制时已把玻璃区域平移到原点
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

    // 效果链：content → 模糊（内层，先作用）→ 折射着色器（外层，后作用）。
    // 与上游同频：blur 带缓存（|Δ| ≤ 0.3 且间隔 ≤ 120ms 才复用），shader effect 每次新建，
    // setRenderEffect 每帧无条件调用（对照 classes2_dump.txt:32598-32681）。
    // 旧注释称「仅改 uniform 时 GPU 不应用新值」——该归因未上机验证，已按上游做法绕开
    boolean wantBlur = blurRadius > 0.01f;
    /*
      模糊缓存窗口用**单调时钟**。原来这里是 System.currentTimeMillis()：算间隔却用墙钟，
      用户改系统时间 / NTP 校时 / 跨时区跳变时这个 120ms 窗口会失真（可能长时间不重建 → 半径改了不生效，
      也可能每帧重建）。本文件其它计时与本轮原生侧一律用 elapsedRealtime。
    */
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

  /**
   * 圆角轮廓处理：不再裁剪（外投影要画出玻璃边界之外，玻璃边界由着色器 SDF 收边 + 1px AA）。
   * cornerRadius 仅作为 uniform 传给着色器。
   */
  private void applyOutline() {
    setClipToOutline(false);
  }

  /** 按 nativeID 在整棵视图树里查找折射源（RN 公开工具类） */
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
      /*
        跨 screen 护栏。

        RNN 每个 component 一个独立 ReactRootView（ReactView extends ReactRootView），但
        getRootView() 会一路爬到 Activity 的 DecorView —— 也就是说 findView 能**穿过**
        ReactRootView 边界，找到别的 screen 里的同 id 视图（典型：push 上去的播放详情，
        去找首页那份源）。那不是「找不到」，是「找到了错的东西」：画面会静默地折射隔壁
        页面的背景，比回落底色更难排查。

        所以只接受与本视图同属一个 ReactRootView 的源。两侧都能判定（均非 null）且不一致
        时按未找到处理 → 走底色兜底 + 200ms 重试（onDraw:357-362 既有行为）。任一侧判定
        不出来时保持原行为，不额外收紧。
      */
      View selfRoot = reactRootOf(this);
      View sourceRoot = reactRootOf(found);
      if (selfRoot != null && sourceRoot != null && selfRoot != sourceRoot) {
        logLookupMiss("cross-screen");
        return null;
      }
      /*
        同一屏内重名检查（debug 专用）。

        cross-screen 护栏只管「隔壁屏」，管不了「同屏多份」：findView 是深度优先、命中即返回
        （RN ReactFindViewUtil.java:54-71），所以同一个 nativeID 若在**同一棵** root 里出现多次
        （典型：把一个源 id 写死在会被多实例渲染的组件内部），它只会静默返回第一个 —— 采到哪个
        完全取决于子节点顺序，画面「有效果但折射的是别的东西」。

        这里只在 debug 下多走一次树（命中 2 个即停），把这种情况喊出来。
      */
      if (com.lxwalnut.music.mobile.BuildConfig.DEBUG && hasDuplicateNativeId(root, nativeId)) {
        logDuplicateNativeId();
      }
      return found;
    } catch (Exception error) {
      android.util.Log.w(TAG, "lookup source failed: " + error);
      return null;
    }
  }

  /** 向上找最近的 ReactRootView（RNN 每个 component 一个，用来判定「是不是同一屏」） */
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

  /**
   * 取源失败的诊断日志：只在 debug 包输出，限流 1s/条。
   *
   * 为什么要留痕：原来这条路是**完全静默**的 —— 源没找到就只有一块底色，日志里什么都没有，
   * 于是「折射没生效」和「源压根没挂」在设备上不可区分（和本轮别处反复踩的假阴性同源）。
   * 现在 `not-found`（树里没有这个 id）与 `cross-screen`（找到了但属于别的屏）分开报。
   */
  private void logLookupMiss(@NonNull String reason) {
    if (!com.lxwalnut.music.mobile.BuildConfig.DEBUG) return;
    long now = android.os.SystemClock.elapsedRealtime();
    if (now - lastLookupLogMs < LOOKUP_LOG_INTERVAL_MS) return;
    lastLookupLogMs = now;
    android.util.Log.d(TAG, "lookupSource(" + sourceNativeId + ") -> " + reason
        + "，回落底色，200ms 后重试");
  }

  /** 同一 nativeID 在同一棵树里是否出现多次（debug 专用，数到 2 个即停，不用走完整棵树） */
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

  /** 同屏重名告警（debug 专用）。注意这条**不回落**，只是告警 —— 措辞与 logLookupMiss 刻意区分 */
  private void logDuplicateNativeId() {
    if (!com.lxwalnut.music.mobile.BuildConfig.DEBUG) return;
    long now = android.os.SystemClock.elapsedRealtime();
    if (now - lastLookupLogMs < LOOKUP_LOG_INTERVAL_MS) return;
    lastLookupLogMs = now;
    android.util.Log.w(TAG, "lookupSource(" + sourceNativeId
        + ") -> dup-nativeid：同一棵树里有多个视图共用这个 nativeID，findView 只取第一个"
        + "（深度优先、命中即返回）。折射可能采到了别的那份，请把 id 收敛到唯一实例。");
  }

  /** 判断 candidate 是否是本视图的祖先（含自身） */
  private boolean isAncestorOfSelf(@NonNull View candidate) {
    View current = this;
    while (current != null) {
      if (current == candidate) return true;
      Object parent = current.getParent();
      current = parent instanceof View ? (View) parent : null;
    }
    return false;
  }

  /** 从 raw 资源读 AGSL 着色器源码 */
  @NonNull
  private static String loadShaderSource(Resources resources) throws IOException {
    // try-with-resources 保证流关闭；读取失败抛给构造方降级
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
