package com.lxwalnut.music.mobile.userApi;

import android.os.Handler;
import android.os.Message;
import android.util.Log;

import com.whl.quickjs.wrapper.QuickJSContext;

public class Console implements QuickJSContext.Console {
  private final Handler eventHandler;

  Console(Handler eventHandler) {
    this.eventHandler = eventHandler;
  }

  private static final int MAX_LOG_LENGTH = 2000;

  private void sendLog(String type, String log) {
    String truncated = log;
    if (truncated != null && truncated.length() > MAX_LOG_LENGTH) {
      truncated = truncated.substring(0, MAX_LOG_LENGTH) + "...(truncated)";
    }
    Message message = this.eventHandler.obtainMessage();
    message.what = HandlerWhat.LOG;
    message.obj = new Object[]{type, truncated};
    Log.d("UserApi Log", "[" + type + "]" + truncated);
    this.eventHandler.sendMessage(message);
  }

  @Override
  public void log(String info) {
    sendLog("log", info);
  }

  @Override
  public void info(String info) {
    sendLog("info", info);
  }

  @Override
  public void warn(String info) {
    sendLog("warn", info);
  }

  @Override
  public void error(String info) {
    sendLog("error", info);
  }
}
