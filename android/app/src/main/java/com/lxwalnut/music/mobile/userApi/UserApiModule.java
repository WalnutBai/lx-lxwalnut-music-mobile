package com.lxwalnut.music.mobile.userApi;

import android.os.Bundle;
import android.os.Handler;
import android.os.Message;
import android.util.Log;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableMap;
import java.util.HashMap;
import org.json.JSONObject;
import java.util.Map;

public class UserApiModule extends ReactContextBaseJavaModule {
  private final Map<String, JavaScriptThread> javaScriptThreads = new HashMap<>();
  private final ReactApplicationContext reactContext;
  private UtilsEvent utilsEvent;
  private int listenerCount = 0;

  UserApiModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
  }

  @Override
  public String getName() {
    return "UserApiModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
    listenerCount += 1;
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    listenerCount = Math.max(0, listenerCount - count);
  }

  @ReactMethod
  public synchronized void loadScript(ReadableMap data) {
    if (utilsEvent == null) utilsEvent = new UtilsEvent(reactContext);
    Bundle info = Arguments.toBundle(data);
    String apiId = info == null ? null : info.getString("id");
    if (apiId == null || apiId.isEmpty()) return;

    destroyThread(apiId);
    JavaScriptThread scriptThread = new JavaScriptThread(reactContext, info);
    javaScriptThreads.put(apiId, scriptThread);
    scriptThread.prepareHandler(new JsHandler(reactContext.getMainLooper(), utilsEvent, apiId));
    scriptThread.getHandler().sendEmptyMessage(HandlerWhat.INIT);
    scriptThread.setUncaughtExceptionHandler((thread, error) -> {
      JavaScriptThread current = javaScriptThreads.get(apiId);
      if (current == null) return;
      Handler handler = current.getHandler();
      Message message = handler.obtainMessage();
      message.what = HandlerWhat.LOG;
      message.obj = new Object[]{"error", "Uncaught exception in JavaScriptThread: " + error.getMessage()};
      handler.sendMessage(message);
      Log.e("JavaScriptThread", "Uncaught exception in plugin " + apiId, error);
    });
  }

  @ReactMethod
  public synchronized void sendAction(String action, String info) {
    try {
      JSONObject envelope = new JSONObject(info);
      String apiId = envelope.optString("__apiId", "");
      JavaScriptThread scriptThread = apiId.isEmpty()
        ? javaScriptThreads.values().stream().findFirst().orElse(null)
        : javaScriptThreads.get(apiId);
      if (scriptThread == null) return;
      Handler handler = scriptThread.getHandler();
      Message message = handler.obtainMessage();
      message.what = HandlerWhat.ACTION;
      message.obj = new Object[]{action, info};
      handler.sendMessage(message);
    } catch (Exception error) {
      Log.e("UserApi", "Invalid action payload", error);
    }
  }

  @ReactMethod
  public synchronized void destroyScript(String apiId) {
    destroyThread(apiId);
  }

  @ReactMethod
  public synchronized void destroy() {
    for (JavaScriptThread thread : javaScriptThreads.values()) stopThread(thread);
    javaScriptThreads.clear();
  }

  private void destroyThread(String apiId) {
    JavaScriptThread thread = javaScriptThreads.remove(apiId);
    if (thread != null) stopThread(thread);
  }

  private void stopThread(JavaScriptThread thread) {
    Handler handler = thread.getHandler();
    if (handler != null) handler.sendEmptyMessage(HandlerWhat.DESTROY);
    thread.stopThread();
  }
}
