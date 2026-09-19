package com.lxwalnut.music.mobile.blur;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.Shader;
import android.os.Build;
import android.renderscript.Allocation;
import android.renderscript.Element;
import android.renderscript.RenderScript;
import android.renderscript.ScriptIntrinsicBlur;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.ViewGroupManager;
import com.facebook.react.uimanager.annotations.ReactProp;
import com.facebook.react.uimanager.events.RCTEventEmitter;
import com.facebook.react.views.view.ReactViewGroup;

import java.util.HashMap;
import java.util.Map;

public class BlurBackdropViewManager extends ViewGroupManager<ReactViewGroup> {
    private static final String REACT_CLASS = "BlurBackdropView";
    private static final String EVENT_NAME = "topBlurStateChange";

    /**
     * 是否走 RenderEffect（硬件加速）路径。
     *
     * RenderEffect / RenderNode.setRenderEffect 自 API 31 (S) 起可用；
     * 更低的版本改走 RenderScript 位图路径（见 {@link BlurBackdropView#drawWithRenderScript}），
     * 于是「真高斯」不再是 API 31+ 的专属能力，API 21–30 也能拿到真高斯而不是图片模糊。
     */
    private static final boolean HAS_RENDER_EFFECT = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;

    /**
     * RenderScript 路径可用的最低版本（ScriptIntrinsicBlur 自 API 18 起提供）。
     * 本工程 minSdk 21，故实际上恒为 true，保留判断只为语义完整。
     */
    private static final boolean HAS_RENDER_SCRIPT =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2;

    /**
     * `ScriptIntrinsicBlur.setRadius()` 的硬上限：超过 25 会抛 IllegalArgumentException。
     * 降采样后半径仍超限时，{@link BlurBackdropView#dispatchDraw} 会自动加大降采样系数
     * （半径与系数同步缩放，有效半径不变），所以这里只作为最后一道钳制。
     */
    private static final float RENDER_SCRIPT_MAX_RADIUS = 25f;

    /**
     * 降采样系数默认值。
     *
     * 取值依据（参考实现 `@react-native-community/blur` → `eightbitlab.com.blurview.BlurView`）：
     * `PreDrawBlurController.init()` 用的是 `new SizeScaler(blurAlgorithm.scaleFactor())`，
     * 而 `RenderEffectBlur.scaleFactor()` 返回的是 `BlurController.DEFAULT_SCALE_FACTOR = 6f`。
     * 注意 RN 壳里那个 `defaultSampling = 10` 是**死参数** —— `BlurViewManagerImpl.setDownsampleFactor`
     * 是空实现（底层库 v2 已移除该配置项），所以真正生效的降采样系数是 6，不是 10。
     */
    private static final float DEFAULT_DOWNSAMPLE_FACTOR = 6f;
    /** 系数 1 = 不做降采样，退化成改造前的全分辨率路径，用于对照排查。 */
    private static final float MIN_DOWNSAMPLE_FACTOR = 1f;
    private static final float MAX_DOWNSAMPLE_FACTOR = 16f;

    private static void emitState(
            @NonNull ReactViewGroup view,
            String state,
            float radiusDp,
            float radiusPx,
            String algorithm
    ) {
        WritableMap event = Arguments.createMap();
        event.putString("state", state);
        event.putInt("api", Build.VERSION.SDK_INT);
        // 实际走的模糊算法：根据 forceRenderScript 标志判断
        event.putString("algorithm", algorithm);
        event.putDouble("radiusDp", radiusDp);
        event.putDouble("radiusPx", radiusPx);
        ((ThemedReactContext) view.getContext())
                .getJSModule(RCTEventEmitter.class)
                .receiveEvent(view.getId(), EVENT_NAME, event);
    }

    private static final class BlurBackdropView extends ReactViewGroup {
        private final RenderNode blurNode;
        private boolean nativeBlurEnabled;
        private boolean drawReported;
        private float radiusDp;
        private float radiusPx;
        private float downsampleFactor = DEFAULT_DOWNSAMPLE_FACTOR;
        private boolean forceRenderScript;

        /*
          RenderScript 路径的复用对象。

          这条路径必须先把内容栅格化成 Bitmap 才能交给 ScriptIntrinsicBlur —— 它只接受 Allocation，
          没有「直接模糊 RenderNode」的能力。Bitmap / Allocation 都按尺寸缓存，只在降采样后的
          目标尺寸变化时重建，避免每帧分配。
        */
        private Bitmap blurBitmap;
        private Canvas blurCanvas;
        private int blurBitmapWidth;
        private int blurBitmapHeight;
        private RenderScript renderScript;
        private ScriptIntrinsicBlur blurScript;
        private Allocation blurInput;
        private Allocation blurOutput;

        BlurBackdropView(@NonNull ThemedReactContext context) {
            super(context);
            blurNode = HAS_RENDER_EFFECT ? new RenderNode("BlurViewNode") : null;
            setWillNotDraw(false);
        }

        void setBlurEnabled(boolean enabled) {
            nativeBlurEnabled = enabled && (HAS_RENDER_EFFECT || HAS_RENDER_SCRIPT);
            drawReported = false;
            if (!nativeBlurEnabled) {
                // 关掉真高斯时立刻释放位图与 RenderScript 上下文，别让它们挂到下一次开启
                releaseRenderScript();
                recycleBlurBitmap();
            }
            invalidate();
        }

        void setRadius(float nextRadiusDp, float nextRadiusPx) {
            radiusDp = nextRadiusDp;
            radiusPx = nextRadiusPx;
            drawReported = false;
            /*
              ⚠️ 必须 invalidate()，否则「只改半径」不会重绘。

              这是「加强模糊预设点了没反应」的根因：JS 侧换档只改 blurRadius 这一个 prop，
              而 dispatchDraw 只在系统派发绘制时才会跑 —— 不主动 invalidate 的话半径字段更新了
              但画面纹丝不动，直到下一次因为别的原因（换图 / 布局变化 / 滚动）才顺带生效。

              对照：setDownsampleFactor() 与 setBlurEnabled() 都调了 invalidate()，只有这里漏了。
            */
            invalidate();
        }

        void setDownsampleFactor(float factor) {
            float clamped = Float.isFinite(factor)
                    ? Math.min(MAX_DOWNSAMPLE_FACTOR, Math.max(MIN_DOWNSAMPLE_FACTOR, factor))
                    : DEFAULT_DOWNSAMPLE_FACTOR;
            if (clamped == downsampleFactor) return;
            downsampleFactor = clamped;
            drawReported = false;
            invalidate();
        }

        void setForceRenderScript(boolean force) {
            if (force == forceRenderScript) return;
            forceRenderScript = force;
            drawReported = false;
            invalidate();
        }

        @Override
        protected void dispatchDraw(@NonNull Canvas canvas) {
            if (!nativeBlurEnabled) {
                super.dispatchDraw(canvas);
                return;
            }

            int width = getWidth();
            int height = getHeight();
            if (width <= 0 || height <= 0) return;

            float factor = downsampleFactor;
            /*
              RenderScript 的 ScriptIntrinsicBlur 半径上限是 25px，而 JS 侧最大档位是 40dp
              （@3x 约 120px）。这里在「降采样后仍超限」时自动把系数抬上去 —— 半径与系数
              同步缩放，所以有效半径不变，只是模糊质量略降，不会出现「超限就完全不模糊」。
            */
            if (!HAS_RENDER_EFFECT && radiusPx > 0f) {
                factor = Math.min(MAX_DOWNSAMPLE_FACTOR, Math.max(factor, radiusPx / RENDER_SCRIPT_MAX_RADIUS));
            }

            /*
              降采样预滤 —— 对齐参考实现（`@react-native-community/blur` → Dimezis BlurView）的机制。

              它的做法是：把内容按 1/N 画进一张小位图，模糊半径**原样**加在这张小位图上，
              绘制时再把整张小位图放大 N 倍（`PreDrawBlurController.draw()` 里的
              `canvas.scale(w / bitmap.getWidth(), ...)`）—— 所以它的有效半径 = 半径 × N。

              我们这里采用同样的「缩小 → 模糊 → 放大」链路，但把半径同步除以 N，于是
              有效半径 = (radiusPx / N) × N = radiusPx，与改造前**逐像素一致**：
              JS 侧 GAUSSIAN_MIN_BLUR / GAUSSIAN_BLUR_GAIN 调出来的手感不会被打乱。
              这样做的收益有两块：
              1. 真正参与高斯卷积的像素只有 1/N² —— N=6 时是 1/36 的模糊计算量，
                 大半径 + 多层背景在低端机上的压力明显下降；
              2. 「缩小 → 模糊 → 放大」本身是一次低通，能抹掉大半径全分辨率模糊容易
                 出现的振铃与色带，观感更接近参考实现那种磨砂玻璃质感。

              N <= 1 时 nodeWidth/nodeHeight 取视图原始尺寸、contentScale 为 1，
              整条路径退化成改造前的行为，便于对照排查。
            */
            boolean downsampled = factor > MIN_DOWNSAMPLE_FACTOR;
            int nodeWidth = downsampled ? Math.max(1, Math.round(width / factor)) : width;
            int nodeHeight = downsampled ? Math.max(1, Math.round(height / factor)) : height;
            float contentScale = downsampled ? 1f / factor : 1f;
            float nodeRadius = radiusPx * contentScale;

            boolean useRenderEffect = HAS_RENDER_EFFECT && !forceRenderScript && blurNode != null;
            if (useRenderEffect) {
                blurNode.setPosition(0, 0, nodeWidth, nodeHeight);
                Canvas recordingCanvas = blurNode.beginRecording(nodeWidth, nodeHeight);
                recordingCanvas.save();
                // 子视图（封面图）按 1/N 画进小尺寸节点；N<=1 时 scale(1,1) 是空操作
                recordingCanvas.scale(contentScale, contentScale);
                super.dispatchDraw(recordingCanvas);
                recordingCanvas.restore();
                blurNode.endRecording();
                blurNode.setRenderEffect(RenderEffect.createBlurEffect(
                        nodeRadius,
                        nodeRadius,
                        Shader.TileMode.MIRROR
                ));

                canvas.save();
                // 按实测比例回绘：round(width / N) * N 与 width 存在舍入差，用实际比值可避免边缘露出一条缝
                canvas.scale((float) width / nodeWidth, (float) height / nodeHeight);
                canvas.drawRenderNode(blurNode);
                canvas.restore();
            } else {
                drawWithRenderScript(canvas, width, height, nodeWidth, nodeHeight, contentScale, nodeRadius);
            }

            if (!drawReported) {
                drawReported = true;
                emitState(this, "drawn", radiusDp, radiusPx, useRenderEffect ? "rendereffect" : "renderscript");
            }
        }

        /**
         * API 21–30 的真高斯路径：内容 → 降采样位图 → ScriptIntrinsicBlur → 放大回绘。
         *
         * 与 RenderEffect 路径的差别只有「模糊算在哪」：那边算在 RenderNode 上（全硬件加速），
         * 这边必须先落成 Bitmap（软件画布）再交给 RenderScript。降采样把位图压到 1/N²，
         * 所以软件栅格化 + RenderScript 的开销在低端机上也是可接受的。
         */
        private void drawWithRenderScript(
                Canvas canvas,
                int width,
                int height,
                int nodeWidth,
                int nodeHeight,
                float contentScale,
                float nodeRadius
        ) {
            if (!ensureBlurBitmap(nodeWidth, nodeHeight)) {
                // 位图分配失败（极端内存压力）：退化成不模糊，保证页面仍能正常渲染
                super.dispatchDraw(canvas);
                return;
            }

            blurBitmap.eraseColor(Color.TRANSPARENT);
            blurCanvas.save();
            blurCanvas.scale(contentScale, contentScale);
            super.dispatchDraw(blurCanvas);
            blurCanvas.restore();

            blurBitmapInPlace(nodeRadius);

            canvas.save();
            canvas.scale((float) width / nodeWidth, (float) height / nodeHeight);
            canvas.drawBitmap(blurBitmap, 0f, 0f, null);
            canvas.restore();
        }

        /** 按降采样后的目标尺寸准备位图；尺寸未变则复用上一帧的。 */
        private boolean ensureBlurBitmap(int targetWidth, int targetHeight) {
            if (blurBitmap != null && !blurBitmap.isRecycled()
                    && blurBitmapWidth == targetWidth && blurBitmapHeight == targetHeight) {
                return true;
            }
            // 尺寸变了 → 位图类型随之变化，旧 Allocation 必须一起销毁重建
            releaseRenderScriptAllocations();
            recycleBlurBitmap();
            try {
                blurBitmap = Bitmap.createBitmap(targetWidth, targetHeight, Bitmap.Config.ARGB_8888);
                blurCanvas = new Canvas(blurBitmap);
                blurBitmapWidth = targetWidth;
                blurBitmapHeight = targetHeight;
                return true;
            } catch (OutOfMemoryError | IllegalArgumentException e) {
                recycleBlurBitmap();
                return false;
            }
        }

        @SuppressWarnings("deprecation")
        private boolean ensureRenderScript() {
            if (renderScript != null && blurScript != null) return true;
            try {
                renderScript = RenderScript.create(getContext());
                blurScript = ScriptIntrinsicBlur.create(renderScript, Element.U8_4(renderScript));
                return true;
            } catch (Throwable throwable) {
                // 个别 ROM 会阉割 RenderScript：这里静默降级成「不模糊」，不影响页面其余部分
                releaseRenderScript();
                return false;
            }
        }

        /** 就地模糊 {@link #blurBitmap}。半径会被钳到 0.1–25，调用方负责保证已做过降采样。 */
        @SuppressWarnings("deprecation")
        private void blurBitmapInPlace(float radius) {
            if (radius <= 0f) return;
            if (blurBitmap == null || blurBitmap.isRecycled()) return;
            if (!ensureRenderScript()) return;

            float safeRadius = Math.min(RENDER_SCRIPT_MAX_RADIUS, Math.max(0.1f, radius));
            try {
                if (blurInput == null || blurOutput == null) {
                    blurInput = Allocation.createFromBitmap(
                            renderScript,
                            blurBitmap,
                            Allocation.MipmapControl.MIPMAP_NONE,
                            Allocation.USAGE_SCRIPT | Allocation.USAGE_SHARED
                    );
                    blurOutput = Allocation.createTyped(renderScript, blurInput.getType());
                }
                blurInput.copyFrom(blurBitmap);
                blurScript.setRadius(safeRadius);
                blurScript.setInput(blurInput);
                blurScript.forEach(blurOutput);
                blurOutput.copyTo(blurBitmap);
            } catch (RuntimeException runtimeException) {
                releaseRenderScript();
            }
        }

        @SuppressWarnings("deprecation")
        private void releaseRenderScriptAllocations() {
            if (blurInput != null) {
                blurInput.destroy();
                blurInput = null;
            }
            if (blurOutput != null) {
                blurOutput.destroy();
                blurOutput = null;
            }
        }

        @SuppressWarnings("deprecation")
        private void releaseRenderScript() {
            releaseRenderScriptAllocations();
            if (blurScript != null) {
                blurScript.destroy();
                blurScript = null;
            }
            if (renderScript != null) {
                renderScript.destroy();
                renderScript = null;
            }
        }

        private void recycleBlurBitmap() {
            if (blurBitmap != null) {
                if (!blurBitmap.isRecycled()) blurBitmap.recycle();
                blurBitmap = null;
            }
            blurCanvas = null;
            blurBitmapWidth = 0;
            blurBitmapHeight = 0;
        }

        void release() {
            nativeBlurEnabled = false;
            if (blurNode != null && HAS_RENDER_EFFECT) {
                blurNode.setRenderEffect(null);
            }
            releaseRenderScript();
            recycleBlurBitmap();
        }
    }

    @NonNull
    @Override
    public String getName() {
        return REACT_CLASS;
    }

    @NonNull
    @Override
    public Map<String, Object> getExportedCustomBubblingEventTypeConstants() {
        Map<String, Object> events = new HashMap<>();
        Map<String, String> registrationNames = new HashMap<>();
        registrationNames.put("bubbled", "onBlurStateChange");
        Map<String, Object> eventConfig = new HashMap<>();
        eventConfig.put("phasedRegistrationNames", registrationNames);
        events.put(EVENT_NAME, eventConfig);
        return events;
    }

    @NonNull
    @Override
    protected ReactViewGroup createViewInstance(@NonNull ThemedReactContext context) {
        BlurBackdropView view = new BlurBackdropView(context);
        if (HAS_RENDER_EFFECT) {
            // 只有 RenderEffect 路径需要硬件层；RenderScript 路径要把子视图画进软件画布，
            // 视图本身带硬件层反而会让子内容画不进去，故低版本不设。
            view.setLayerType(ReactViewGroup.LAYER_TYPE_HARDWARE, null);
        }
        return view;
    }

    @ReactProp(name = "trueGaussian", defaultBoolean = false)
    public void setTrueGaussian(@NonNull ReactViewGroup view, boolean enabled) {
        if (view instanceof BlurBackdropView) {
            BlurBackdropView blurView = (BlurBackdropView) view;
            blurView.setBlurEnabled(enabled);
            String algorithm = blurView.forceRenderScript ? "renderscript" : (HAS_RENDER_EFFECT ? "rendereffect" : "renderscript");
            emitState(view, enabled ? "native-enabled" : "image-fallback", 0f, 0f, algorithm);
        }
    }

    @ReactProp(name = "blurRadius", defaultFloat = 0f)
    public void setBlurRadius(@NonNull ReactViewGroup view, float radiusDp) {
        if (!Float.isFinite(radiusDp) || radiusDp <= 0f) {
            if (view instanceof BlurBackdropView) {
                BlurBackdropView blurView = (BlurBackdropView) view;
                blurView.setBlurEnabled(false);
                blurView.setRadius(0f, 0f);
            }
            String algorithm = (view instanceof BlurBackdropView && ((BlurBackdropView) view).forceRenderScript) ? "renderscript" : (HAS_RENDER_EFFECT ? "rendereffect" : "renderscript");
            emitState(view, "cleared", radiusDp, 0f, algorithm);
            return;
        }

        float appliedRadiusDp = Math.min(radiusDp, 100f);
        float radiusPx = appliedRadiusDp
                * view.getResources().getDisplayMetrics().density;
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).setRadius(appliedRadiusDp, radiusPx);
        }
        String algorithm = (view instanceof BlurBackdropView && ((BlurBackdropView) view).forceRenderScript) ? "renderscript" : (HAS_RENDER_EFFECT ? "rendereffect" : "renderscript");
        emitState(view, "configured", appliedRadiusDp, radiusPx, algorithm);
    }

    /**
     * 降采样系数。传 1 表示不做降采样（退化成改造前的全分辨率模糊）。
     * 缺省（JS 侧不传）时用 {@link #DEFAULT_DOWNSAMPLE_FACTOR}。
     */
    @ReactProp(name = "downsampleFactor", defaultFloat = DEFAULT_DOWNSAMPLE_FACTOR)
    public void setDownsampleFactor(@NonNull ReactViewGroup view, float factor) {
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).setDownsampleFactor(factor);
        }
    }

    /**
     * 强制使用 RenderScript 路径（软件降级），即使设备支持 RenderEffect（API 31+）。
     * 用于性能对比测试。
     */
    @ReactProp(name = "forceRenderScript", defaultBoolean = false)
    public void setForceRenderScript(@NonNull ReactViewGroup view, boolean force) {
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).setForceRenderScript(force);
        }
    }

    @Override
    public void onDropViewInstance(@NonNull ReactViewGroup view) {
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).release();
        }
        super.onDropViewInstance(view);
    }
}
