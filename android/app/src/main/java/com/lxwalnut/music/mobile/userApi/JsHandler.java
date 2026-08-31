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
    WritableMap params = createParams("log");
    params.putString("type", (String) data[0]);
    params.putString("log", (String) data[1]);
    utilsEvent.sendEvent(utilsEvent.API_ACTION, params);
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
