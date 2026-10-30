package com.lxwalnut.music.mobile.blur;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.Shader;
import android.os.Build;
import android.os.SystemClock;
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

import com.lxwalnut.music.mobile.BuildConfig;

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

    /**
     * `freezeBlur` 复用帧的**最长有效期**（毫秒）。这是「调用方忘了解冻」的兜底，不是动画时长。
     *
     * 为什么必须有：冻结是「不发新帧」的状态，一旦 `freezeBlur` 因为回调丢失（动画被打断、
     * 组件在动画中途重挂、JS 侧 setState 抛错）滞留成 true，画面会**永远**停在那张旧缓存上
     * —— 连切歌换封面都不再刷新。加上有效期之后，最坏情况从「永久陈旧」降级成
     * 「每 1.5s 补一次全量重算」。
     *
     * 取值依据：抽屉开 300ms / 关 260ms（`DrawerLayoutFixed.tsx` 的 timing），1500ms 给了
     * 5 倍余量——低端机 + JS 线程卡顿下也不会在动画没结束时就把缓存判过期。
     */
    private static final long FREEZE_MAX_MS = 1500L;

    /**
     * `drawn` 状态事件的**上报节流窗口**（毫秒）。纯埋点参数，不是产品行为。
     *
     * 为什么需要：非冻结态下 `dispatchDraw` 是逐帧跑的，若每帧都往 JS 发事件，那是往渲染热路径里
     * 灌日志。200ms 一档 ⇒ 最坏 5 条/秒，与一次高斯卷积不在一个量级。
     *
     * 为什么不能沿用原来的 `drawReported` 闩锁：切歌换封面**不经过任何 setter**，闩锁永不复位，
     * 于是「关闭态切歌到底有没有真重算」这条（测帧的 M7）一条事件都拿不到。改成节流 + 强制位
     * （{@link BlurBackdropView#forceNextDrawnEmit}）后，持续重算也能出数，状态翻转一定出数。
     */
    private static final long DRAWN_EMIT_INTERVAL_MS = 200L;

    /**
     * 状态事件总开关：**只在 debug 包发**。
     *
     * 为什么必须由原生侧关掉，而不是只靠 JS 的 `__DEV__`：`onBlurStateChange={__DEV__ ? probe : undefined}`
     * 只是「没挂监听」，原生 `dispatchDraw` 仍然会照常构造 WritableMap、走 `RCTEventEmitter`
     * 往 JS 桥投递一个没人收的事件 —— release 包上这是纯开销，200ms 一条、每个模糊层各自算。
     *
     * `BuildConfig.DEBUG` 是编译期常量，release 里为 false ⇒ 整段被 R8 直接消掉，产品包零成本。
     * 连带效果：release 包上「一条事件都没有」是**编译期确定**的，不是运行期现象 —— 取样口径
     * 必须写明「debug 包」，否则静默会被再次误读成 HWUI 剔除。
     */
    private static final boolean EMIT_STATE_ENABLED = BuildConfig.DEBUG;

    private static void emitState(
            @NonNull ReactViewGroup view,
            String state,
            float radiusDp,
            float radiusPx,
            String algorithm
    ) {
        /* release 包里整段不执行（BuildConfig.DEBUG 是编译期常量）：不建 map、不投桥 */
        if (!EMIT_STATE_ENABLED) return;
        WritableMap event = Arguments.createMap();
        event.putString("state", state);
        event.putInt("api", Build.VERSION.SDK_INT);
        // 实际走的模糊算法：根据 forceRenderScript 标志判断
        event.putString("algorithm", algorithm);
        event.putDouble("radiusDp", radiusDp);
        event.putDouble("radiusPx", radiusPx);
        /*
          两个原始判别位（纯埋点）：
          drawCount —— 该 view 全量重算的累计计数；冻结复用期间应当不涨。
          reused   —— 本条事件来自复用分支还是重算分支。
          测帧的 M3（冻结真生效）/ M7（关闭态切歌是否真重算）只认这两个字段，不认「state 连续不变」。
        */
        event.putInt("drawCount", view instanceof BlurBackdropView ? ((BlurBackdropView) view).drawCount : 0);
        event.putBoolean("reused", view instanceof BlurBackdropView && ((BlurBackdropView) view).lastDrawnReused);
        ((ThemedReactContext) view.getContext())
                .getJSModule(RCTEventEmitter.class)
                .receiveEvent(view.getId(), EVENT_NAME, event);
    }

    private static final class BlurBackdropView extends ReactViewGroup {
        private final RenderNode blurNode;
        private boolean nativeBlurEnabled;
        /*
          —— 以下三个字段与 {@link #emitDrawnState} 全部是**观测埋点，可整段删除**，不参与绘制决策 ——

          drawCount          全量重算的累计次数（复用分支不增）。判据：复用生效时它不涨。
          lastDrawnReused    最近一次上报来自哪个分支：true=复用上一帧，false=真重算。
          forceNextDrawnEmit setter 复位后置位，保证状态翻转后的首帧一定上报，不被节流窗口吞掉。
        */
        private int drawCount;
        private boolean lastDrawnReused;
        private boolean forceNextDrawnEmit = true;
        private long lastDrawnEmitMs;
        private boolean pendingTrailingEmit;
        /** 尾帧补报：只重发一条状态事件，不做任何绘制。可整段删除。 */
        private final Runnable trailingEmit = new Runnable() {
            @Override
            public void run() {
                pendingTrailingEmit = false;
                if (!nativeBlurEnabled || !isAttachedToWindow()) return;
                emitDrawnStateNow();
            }
        };
        private float radiusDp;
        private float radiusPx;
        private float downsampleFactor = DEFAULT_DOWNSAMPLE_FACTOR;
        private boolean forceRenderScript;

        /*
          帧复用状态（见 setFreezeBlur）。
          抽屉开合这类「上层正在平移、背景内容本身一帧都不变」的场景，原本每次 dispatchDraw
          都要重新录制子树 + 重新跑一遍高斯。frozenFrameValid 记的是「上一帧已经录好/糊好的
          那份结果，在什么尺寸与半径下有效」——尺寸或半径一变立刻作废，正确性优先。
        */
        private boolean freezeBlur;
        private boolean frozenFrameValid;
        private int frozenWidth;
        private int frozenHeight;
        private float frozenNodeRadius;
        private RenderEffect cachedBlurEffect;
        private float cachedBlurEffectRadius = -1f;
        /** 上一次全量重算的完成时刻（`SystemClock.elapsedRealtime`），`freezeBlur` 的复用期限从它起算。 */
        private long frozenFrameAtMs;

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
            forceNextDrawnEmit = true;
            frozenFrameValid = false;
            if (!nativeBlurEnabled) {
                // 关掉真高斯时立刻释放位图与 RenderScript 上下文，别让它们挂到下一次开启
                releaseRenderScript();
                recycleBlurBitmap();
            }
            invalidate();
        }

        void setRadius(float nextRadiusDp, float nextRadiusPx) {
            /*
              半径没变就直接返回。
              RN 每次重渲染都会把 blurRadius 重新下发一遍（值相同也会进 setter），而这里一旦
              往下走就会置 forceNextDrawnEmit=true + invalidate() —— 等于把整棵子树重录一次、高斯重算
              一遍。抽屉开合期间上层每帧重绘，这条早退能省掉一整套白工。
            */
            if (nextRadiusDp == radiusDp && nextRadiusPx == radiusPx) return;
            radiusDp = nextRadiusDp;
            radiusPx = nextRadiusPx;
            frozenFrameValid = false;
            forceNextDrawnEmit = true;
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
            forceNextDrawnEmit = true;
            frozenFrameValid = false;
            invalidate();
        }

        void setForceRenderScript(boolean force) {
            if (force == forceRenderScript) return;
            forceRenderScript = force;
            forceNextDrawnEmit = true;
            frozenFrameValid = false;
            invalidate();
        }

        /*
          冻结 / 解冻模糊重算。

          背景内容（封面 + 渐变）在一段平移动画里一帧都不变，但 300ms 内 dispatchDraw 会跑
          十几到几十次，每次都是「重录子树 → 重跑高斯」。置 true 之后，只要尺寸与半径不变，
          后续每帧只把上一帧的结果贴回去，重活一次都不干。

          谁负责开关：调用方（抽屉/播放页）在动画开始置 true、结束置 false。
          解冻时作废缓存并重画一帧，保证封面已换的情况下画面立刻回到真实内容。
        */
        void setFreezeBlur(boolean freeze) {
            if (freeze == freezeBlur) return;
            freezeBlur = freeze;
            if (!freeze) frozenFrameValid = false;
            forceNextDrawnEmit = true;
            invalidate();
        }

        /*
          RenderEffect 也缓存：createBlurEffect 每帧新建一个原生对象，虽然值一样，
          但在冻结/动画期间是纯 GC 抖动。半径相同就复用同一个。
        */
        /*
          上报一次「本帧是怎么画的」。**纯观测埋点，可整段删除，不参与任何绘制决策。**

          节流与强制位的理由见 DRAWN_EMIT_INTERVAL_MS 的注释：非冻结态逐帧重算，不能每帧
          发事件；而状态翻转（换半径/开关冻结/开关真高斯）后的首帧必须发，否则判据会被窗口吞掉。

          ⚠️ 还有一处必须堵的洞：换封面触发的那几次重算通常挤在几十毫秒内，如果上一批上报
          刚过没多久，整批都会落进节流窗口被吞掉 —— 看上去就是「drawCount 没涨」，M7 直接
          变成假阴性。所以被吞时挂一条窗口结束后的**尾帧补报**，只补一帧、不额外做任何绘制。
        */
        private void emitDrawnState() {
            long now = SystemClock.elapsedRealtime();
            if (!forceNextDrawnEmit && now - lastDrawnEmitMs < DRAWN_EMIT_INTERVAL_MS) {
                scheduleTrailingEmit();
                return;
            }
            emitDrawnStateNow();
        }

        private void emitDrawnStateNow() {
            forceNextDrawnEmit = false;
            lastDrawnEmitMs = SystemClock.elapsedRealtime();
            emitState(this, "drawn", radiusDp, radiusPx,
                    HAS_RENDER_EFFECT && !forceRenderScript ? "rendereffect" : "renderscript");
        }

        private void scheduleTrailingEmit() {
            if (pendingTrailingEmit) return;
            pendingTrailingEmit = true;
            postDelayed(trailingEmit, DRAWN_EMIT_INTERVAL_MS);
        }

        private RenderEffect obtainBlurEffect(float radius) {
            if (cachedBlurEffect != null && Math.abs(cachedBlurEffectRadius - radius) < 0.01f) {
                return cachedBlurEffect;
            }
            cachedBlurEffect = RenderEffect.createBlurEffect(
                    radius,
                    radius,
                    Shader.TileMode.MIRROR
            );
            cachedBlurEffectRadius = radius;
            return cachedBlurEffect;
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

            /*
              帧复用（freezeBlur）：尺寸、半径都对得上上一帧时，直接把上一帧的结果贴回画布，
              不重录子树、不重跑高斯。动画期间这里是省掉全部重活的那一刀；
              任何一项对不上（旋转、换半径、换档位）就照常全量重算，正确性优先。
            */
            boolean reuseFrozenFrame = freezeBlur && frozenFrameValid
                    && frozenWidth == width
                    && frozenHeight == height
                    && Math.abs(frozenNodeRadius - nodeRadius) < 0.01f
                    && SystemClock.elapsedRealtime() - frozenFrameAtMs <= FREEZE_MAX_MS;
            if (reuseFrozenFrame) {
                canvas.save();
                canvas.scale((float) width / nodeWidth, (float) height / nodeHeight);
                if (useRenderEffect) {
                    canvas.drawRenderNode(blurNode);
                } else if (blurBitmap != null && !blurBitmap.isRecycled()) {
                    canvas.drawBitmap(blurBitmap, 0f, 0f, null);
                }
                canvas.restore();
                /* 复用也算绘制过一次；reused=true 且 drawCount 不涨，才是「冻结真生效」的判据 */
                lastDrawnReused = true;
                emitDrawnState();
                return;
            }

            if (useRenderEffect) {
                blurNode.setPosition(0, 0, nodeWidth, nodeHeight);
                Canvas recordingCanvas = blurNode.beginRecording(nodeWidth, nodeHeight);
                recordingCanvas.save();
                // 子视图（封面图）按 1/N 画进小尺寸节点；N<=1 时 scale(1,1) 是空操作
                recordingCanvas.scale(contentScale, contentScale);
                super.dispatchDraw(recordingCanvas);
                recordingCanvas.restore();
                blurNode.endRecording();
                blurNode.setRenderEffect(obtainBlurEffect(nodeRadius));

                canvas.save();
                // 按实测比例回绘：round(width / N) * N 与 width 存在舍入差，用实际比值可避免边缘露出一条缝
                canvas.scale((float) width / nodeWidth, (float) height / nodeHeight);
                canvas.drawRenderNode(blurNode);
                canvas.restore();
            } else {
                drawWithRenderScript(canvas, width, height, nodeWidth, nodeHeight, contentScale, nodeRadius);
            }

            /* 记下本帧结果与它的有效性条件，供 freezeBlur 复用（RenderScript 分配失败则不记） */
            frozenFrameValid = useRenderEffect || (blurBitmap != null && !blurBitmap.isRecycled());
            frozenWidth = width;
            frozenHeight = height;
            frozenNodeRadius = nodeRadius;
            frozenFrameAtMs = SystemClock.elapsedRealtime();

            /* 全量重算计数（复用分支不增）—— M7「关闭态切歌是否真重算」就看它涨不涨 */
            drawCount++;
            lastDrawnReused = false;
            emitDrawnState();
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
            removeCallbacks(trailingEmit);
            pendingTrailingEmit = false;
            frozenFrameValid = false;
            cachedBlurEffect = null;
            cachedBlurEffectRadius = -1f;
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

    /**
     * 冻结模糊重算（默认 false，行为与改造前完全一致）。
     *
     * true 时：只要尺寸与半径不变，之后每次 dispatchDraw 直接复用上一帧已糊好的结果，
     * 不再重录子树、不再重跑高斯 —— 给「上层正在平移/缩放、但背景内容本身不变」的动画用
     * （典型：侧边栏抽屉开合、列表拖动）。
     * 调用方负责在动画开始置 true、结束置 false；解冻会自动作废缓存并重画一帧。
     */
    @ReactProp(name = "freezeBlur", defaultBoolean = false)
    public void setFreezeBlur(@NonNull ReactViewGroup view, boolean freeze) {
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).setFreezeBlur(freeze);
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
