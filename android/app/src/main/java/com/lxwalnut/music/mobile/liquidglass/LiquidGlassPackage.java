package com.lxwalnut.music.mobile.liquidglass;

import androidx.annotation.NonNull;

import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.ViewManager;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** 液态玻璃包注册器（写法与 BlurBackdropPackage 一致） */
public class LiquidGlassPackage implements ReactPackage {
  @NonNull
  @Override
  public List<NativeModule> createNativeModules(@NonNull ReactApplicationContext context) {
    return Collections.emptyList();
  }

  @NonNull
  @Override
  public List<ViewManager> createViewManagers(@NonNull ReactApplicationContext context) {
    List<ViewManager> managers = new ArrayList<>();
    managers.add(new LiquidGlassViewManager());
    return managers;
  }
}
