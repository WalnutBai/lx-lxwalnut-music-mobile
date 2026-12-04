package com.lxwalnut.music.mobile.lyric;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;
import com.reactnativecommunity.webview.RNCWebView;
import com.reactnativecommunity.webview.RNCWebViewClient;
import com.reactnativecommunity.webview.RNCWebViewManager;
import com.reactnativecommunity.webview.RNCWebViewWrapper;

import java.util.Collections;

public class FoliaWebViewManager extends RNCWebViewManager {
    private static final String HOST = "folia.lx.invalid";
    private static final String BRIDGE = "ReactNativeWebView";

    @Override
    public String getName() {
        return "LxFoliaWebView";
    }

    @Override
    @ReactProp(name = "messagingEnabled")
    public void setMessagingEnabled(RNCWebViewWrapper wrapper, boolean enabled) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            super.setMessagingEnabled(wrapper, enabled);
            return;
        }
        RNCWebView webView = wrapper.getWebView();
        WebViewCompat.removeWebMessageListener(webView, BRIDGE);
        if (!enabled) return;
        // RN checks the full player/settings URL. Android supplies only the sender's origin.
        WebViewCompat.addWebMessageListener(webView, BRIDGE, Collections.singleton("https://" + HOST),
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    if (isMainFrame && message.getType() == WebMessageCompat.TYPE_STRING) {
                        dispatchMessage(webView, message.getData(), view.getUrl());
                    }
                });
    }

    private static void dispatchMessage(RNCWebView webView, String data, String pageUrl) {
        if (data == null) return;
        if (pageUrl != null && data.startsWith("{\"type\":\"first-frame\",")
                && WebViewFeature.isFeatureSupported(WebViewFeature.VISUAL_STATE_CALLBACK)) {
            WebViewCompat.postVisualStateCallback(webView, 0, requestId -> {
                if (webView.isAttachedToWindow() && pageUrl.equals(webView.getUrl())) {
                    webView.onMessage(data, pageUrl);
                }
            });
        } else {
            webView.onMessage(data, pageUrl);
        }
    }

    @Override
    protected void addEventEmitters(@NonNull ThemedReactContext context, RNCWebViewWrapper wrapper) {
        super.addEventEmitters(context, wrapper);
        WebViewAssetLoader.AssetsPathHandler assets = new WebViewAssetLoader.AssetsPathHandler(context);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/", path -> assets.handle("folia/" + path))
                .build();

        wrapper.getWebView().setWebViewClient(new RNCWebViewClient() {
            private boolean isLocal(Uri uri) {
                return "https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isLocal(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !isLocal(Uri.parse(url));
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!HOST.equals(uri.getHost())) return null;
                if (isLocal(uri) && !uri.getPathSegments().contains("..")) {
                    WebResourceResponse resource = loader.shouldInterceptRequest(uri);
                    if (resource != null) return resource;
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                        Collections.emptyMap(), null);
            }
        });
    }
}
