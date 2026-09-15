package com.lxwalnut.music.mobile.blur;

import android.graphics.Canvas;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.Shader;
import android.os.Build;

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

    private static void emitState(
            @NonNull ReactViewGroup view,
            String state,
            float radiusDp,
            float radiusPx
    ) {
        WritableMap event = Arguments.createMap();
        event.putString("state", state);
        event.putInt("api", Build.VERSION.SDK_INT);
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

        BlurBackdropView(@NonNull ThemedReactContext context) {
            super(context);
            blurNode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? new RenderNode("BlurViewNode")
                    : null;
            setWillNotDraw(false);
        }

        void setBlurEnabled(boolean enabled) {
            nativeBlurEnabled = enabled && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;
            drawReported = false;
        }

        void setRadius(float nextRadiusDp, float nextRadiusPx) {
            radiusDp = nextRadiusDp;
            radiusPx = nextRadiusPx;
            drawReported = false;
        }

        @Override
        protected void dispatchDraw(@NonNull Canvas canvas) {
            if (!nativeBlurEnabled || blurNode == null) {
                super.dispatchDraw(canvas);
                return;
            }

            int width = getWidth();
            int height = getHeight();
            if (width <= 0 || height <= 0) return;

            blurNode.setPosition(0, 0, width, height);
            Canvas recordingCanvas = blurNode.beginRecording(width, height);
            super.dispatchDraw(recordingCanvas);
            blurNode.endRecording();
            blurNode.setRenderEffect(RenderEffect.createBlurEffect(
                    radiusPx,
                    radiusPx,
                    Shader.TileMode.MIRROR
            ));
            canvas.drawRenderNode(blurNode);

            if (!drawReported) {
                drawReported = true;
                emitState(this, "drawn", radiusDp, radiusPx);
            }
        }

        void release() {
            nativeBlurEnabled = false;
            if (blurNode != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                blurNode.setRenderEffect(null);
            }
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            view.setLayerType(ReactViewGroup.LAYER_TYPE_HARDWARE, null);
        }
        return view;
    }

    @ReactProp(name = "trueGaussian", defaultBoolean = false)
    public void setTrueGaussian(@NonNull ReactViewGroup view, boolean enabled) {
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).setBlurEnabled(enabled);
            emitState(view, enabled ? "native-enabled" : "image-fallback", 0f, 0f);
        }
    }

    @ReactProp(name = "blurRadius", defaultFloat = 0f)
    public void setBlurRadius(@NonNull ReactViewGroup view, float radiusDp) {
        if (!Float.isFinite(radiusDp) || radiusDp <= 0f) {
            if (view instanceof BlurBackdropView) {
                ((BlurBackdropView) view).setBlurEnabled(false);
                ((BlurBackdropView) view).setRadius(0f, 0f);
            }
            emitState(view, "cleared", radiusDp, 0f);
            return;
        }

        float appliedRadiusDp = Math.min(radiusDp, 100f);
        float radiusPx = appliedRadiusDp
                * view.getResources().getDisplayMetrics().density;
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).setRadius(appliedRadiusDp, radiusPx);
        }
        emitState(view, "configured", appliedRadiusDp, radiusPx);
    }

    @Override
    public void onDropViewInstance(@NonNull ReactViewGroup view) {
        if (view instanceof BlurBackdropView) {
            ((BlurBackdropView) view).release();
        }
        super.onDropViewInstance(view);
    }
}
