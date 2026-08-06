package com.lxwalnut.music.mobile.audiofx;

import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.ViewManager;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import androidx.annotation.NonNull;

/**
 * 系统音频特效（第一档）桥接包：立体声宽度、低音、高音、等响度、混响、系统空间音频。
 * 全部基于 android.media.audiofx.* 的公开 API，挂载到播放器音频会话（复用 EqualizerModule 的 keepalive 占位会话范式）。
 */
public class AudioFxPackage implements ReactPackage {
    @NonNull
    @Override
    public List<NativeModule> createNativeModules(@NonNull ReactApplicationContext context) {
        List<NativeModule> modules = new ArrayList<>();
        modules.add(new AudioFxModule(context));
        return modules;
    }

    @NonNull
    @Override
    public List<ViewManager> createViewManagers(@NonNull ReactApplicationContext context) {
        return Collections.emptyList();
    }
}
