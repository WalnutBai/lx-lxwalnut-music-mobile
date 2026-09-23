package com.lxwalnut.music.mobile.userApi;

import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.util.Log;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;

public class JsHandler extends Handler {
  private final UtilsEvent utilsEvent;
  private final String apiId;

  JsHandler(Looper looper, UtilsEvent utilsEvent, String apiId) {
    super(looper);
    this.utilsEvent = utilsEvent;
    this.apiId = apiId;
  }

  private WritableMap createParams(String action) {
    WritableMap params = Arguments.createMap();
    params.putString("action", action);
    params.putString("apiId", apiId);
    return params;
  }

  private void sendInitFailedEvent(String errorMessage) {
    WritableMap params = createParams("init");
    params.putString("errorMessage", errorMessage);
    params.putString("data", "{ \"info\": null, \"status\": false, \"errorMessage\": \"Create JavaScript Env Failed\" }");
    utilsEvent.sendEvent(utilsEvent.API_ACTION, params);
    sendLogEvent(new Object[]{"error", errorMessage});
  }

  private void sendLogEvent(Object[] data) {
    // Plugin logs are discarded by the JS side (case "log": break) and have no consumer.
    // Delivering every line wakes the JS thread and JSON.parses the payload there;
    // heavy plugin logging during startup froze the JS thread for seconds.
    // Plugin logs remain visible in logcat via Console.java.
  }

  private void sendActionEvent(String action, String data) {
    WritableMap params = createParams(action);
    params.putString("data", data);
    utilsEvent.sendEvent(utilsEvent.API_ACTION, params);
  }

  @Override
  public void handleMessage(Message msg) {
    switch (msg.what) {
      case HandlerWhat.INIT_SUCCESS: break;
      case HandlerWhat.INIT_FAILED:
        sendInitFailedEvent((String) msg.obj);
        break;
      case HandlerWhat.ACTION:
        Object[] action = (Object[]) msg.obj;
        sendActionEvent((String) action[0], (String) action[1]);
        break;
      case HandlerWhat.LOG:
        sendLogEvent((Object[]) msg.obj);
        break;
      default:
        Log.w("UserApi [api call]", "Unknown message what: " + msg.what);
        break;
    }
  }
}
