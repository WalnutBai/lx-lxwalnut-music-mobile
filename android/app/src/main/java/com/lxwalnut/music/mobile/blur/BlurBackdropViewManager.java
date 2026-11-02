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

    private static final boolean HAS_RENDER_EFFECT = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;

    private static final boolean HAS_RENDER_SCRIPT =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2;

    private static final float RENDER_SCRIPT_MAX_RADIUS = 25f;

    private static final float DEFAULT_DOWNSAMPLE_FACTOR = 6f;
    private static final float MIN_DOWNSAMPLE_FACTOR = 1f;
    private static final float MAX_DOWNSAMPLE_FACTOR = 16f;

    private static final long FREEZE_MAX_MS = 1500L;

    private static final long DRAWN_EMIT_INTERVAL_MS = 200L;

    private static final boolean EMIT_STATE_ENABLED = BuildConfig.DEBUG;

    private static void emitState(
            @NonNull ReactViewGroup view,
            String state,
            float radiusDp,
            float radiusPx,
            String algorithm
    ) {
        if (!EMIT_STATE_ENABLED) return;
        WritableMap event = Arguments.createMap();
        event.putString("state", state);
        event.putInt("api", Build.VERSION.SDK_INT);
        event.putString("algorithm", algorithm);
        event.putDouble("radiusDp", radiusDp);
        event.putDouble("radiusPx", radiusPx);
        event.putInt("drawCount", view instanceof BlurBackdropView ? ((BlurBackdropView) view).drawCount : 0);
        event.putBoolean("reused", view instanceof BlurBackdropView && ((BlurBackdropView) view).lastDrawnReused);
        ((ThemedReactContext) view.getContext())
                .getJSModule(RCTEventEmitter.class)
                .receiveEvent(view.getId(), EVENT_NAME, event);
    }

    private static final class BlurBackdropView extends ReactViewGroup {
        private final RenderNode blurNode;
        private boolean nativeBlurEnabled;
        private int drawCount;
        private boolean lastDrawnReused;
        private boolean forceNextDrawnEmit = true;
        private long lastDrawnEmitMs;
        private boolean pendingTrailingEmit;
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

        private boolean freezeBlur;
        private boolean frozenFrameValid;
        private int frozenWidth;
        private int frozenHeight;
        private float frozenNodeRadius;
        private RenderEffect cachedBlurEffect;
        private float cachedBlurEffectRadius = -1f;
        private long frozenFrameAtMs;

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
                releaseRenderScript();
                recycleBlurBitmap();
            }
            invalidate();
        }

        void setRadius(float nextRadiusDp, float nextRadiusPx) {
            if (nextRadiusDp == radiusDp && nextRadiusPx == radiusPx) return;
            radiusDp = nextRadiusDp;
            radiusPx = nextRadiusPx;
            frozenFrameValid = false;
            forceNextDrawnEmit = true;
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

        void setFreezeBlur(boolean freeze) {
            if (freeze == freezeBlur) return;
            freezeBlur = freeze;
            if (!freeze) frozenFrameValid = false;
            forceNextDrawnEmit = true;
            invalidate();
        }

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
            if (!HAS_RENDER_EFFECT && radiusPx > 0f) {
                factor = Math.min(MAX_DOWNSAMPLE_FACTOR, Math.max(factor, radiusPx / RENDER_SCRIPT_MAX_RADIUS));
            }

            boolean downsampled = factor > MIN_DOWNSAMPLE_FACTOR;
            int nodeWidth = downsampled ? Math.max(1, Math.round(width / factor)) : width;
            int nodeHeight = downsampled ? Math.max(1, Math.round(height / factor)) : height;
            float contentScale = downsampled ? 1f / factor : 1f;
            float nodeRadius = radiusPx * contentScale;

            boolean useRenderEffect = HAS_RENDER_EFFECT && !forceRenderScript && blurNode != null;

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
                lastDrawnReused = true;
                emitDrawnState();
                return;
            }

            if (useRenderEffect) {
                blurNode.setPosition(0, 0, nodeWidth, nodeHeight);
                Canvas recordingCanvas = blurNode.beginRecording(nodeWidth, nodeHeight);
                recordingCanvas.save();
                recordingCanvas.scale(contentScale, contentScale);
                super.dispatchDraw(recordingCanvas);
                recordingCanvas.restore();
                blurNode.endRecording();
                blurNode.setRenderEffect(obtainBlurEffect(nodeRadius));

                canvas.save();
                canvas.scale((float) width / nodeWidth, (float) height / nodeHeight);
                canvas.drawRenderNode(blurNode);
                canvas.restore();
            } else {
                drawWithRenderScript(canvas, width, height, nodeWidth, nodeHeight, contentScale, nodeRadius);
            }

            frozenFrameValid = useRenderEffect || (blurBitmap != null && !blurBitmap.isRecycled());
            frozenWidth = width;
            frozenHeight = height;
            frozenNodeRadius = nodeRadius;
            frozenFrameAtMs = SystemClock.elapsedRealtime();

            drawCount++;
            lastDrawnReused = false;
            emitDrawnState();
        }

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

        private boolean ensureBlurBitmap(int targetWidth, int targetHeight) {
            if (blurBitmap != null && !blurBitmap.isRecycled()
                    && blurBitmapWidth == targetWidth && blurBitmapHeight == targetHeight) {
                return true;
            }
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
                releaseRenderScript();
                return false;
            }
        }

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

    @ReactProp(name = "downsampleFactor", defaultFloat = DEFAULT_DOWNSAMPLE_FACTOR)
    public void setDownsampleFactor(@NonNull ReactViewGroup view, float factor) {
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).setDownsampleFactor(factor);
        }
    }

    @ReactProp(name = "forceRenderScript", defaultBoolean = false)
    public void setForceRenderScript(@NonNull ReactViewGroup view, boolean force) {
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).setForceRenderScript(force);
        }
    }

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
