package com.lxwalnut.music.mobile;

import com.facebook.react.PackageList;
import android.os.Bundle;
import com.reactnativenavigation.NavigationApplication;
import com.facebook.react.ReactNativeHost;
import com.facebook.react.ReactPackage;
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint;
import com.reactnativenavigation.react.NavigationReactNativeHost;
import java.util.List;

import com.guichaguri.trackplayer.service.MusicService;
import com.lxwalnut.music.mobile.cache.CachePackage;
import com.lxwalnut.music.mobile.crypto.CryptoPackage;
import com.lxwalnut.music.mobile.lyric.LyricPackage;
import com.lxwalnut.music.mobile.mediaStore.MediaStorePackage;
import com.lxwalnut.music.mobile.recognition.MusicRecognitionPackage;
import com.lxwalnut.music.mobile.userApi.UserApiPackage;
import com.lxwalnut.music.mobile.utils.UtilsPackage;
import com.lxwalnut.music.mobile.widget.MusicWidgetProvider;
import com.lxwalnut.music.mobile.widget.WidgetPackage;
import com.lxwalnut.music.mobile.visualizer.ProxyPackage;
import com.lxwalnut.music.mobile.qmc.QmcPackage;
import com.lxwalnut.music.mobile.audiofx.AudioFxPackage;
import com.lxwalnut.music.mobile.audioQuality.AudioQualityPackage;
import com.lxwalnut.music.mobile.amdecrypt.AmDecryptPackage;
import com.lxwalnut.music.mobile.font.FontPackage;
import com.lxwalnut.music.mobile.blur.BlurBackdropPackage;
import com.lxwalnut.music.mobile.liquidglass.LiquidGlassPackage;

public class MainApplication extends NavigationApplication {

  private final ReactNativeHost mReactNativeHost =
      new NavigationReactNativeHost(this) {
        @Override
        public boolean getUseDeveloperSupport() {
          return BuildConfig.DEBUG;
        }

        @Override
        protected List<ReactPackage> getPackages() {
          @SuppressWarnings("UnnecessaryLocalVariable")
          List<ReactPackage> packages = new PackageList(this).getPackages();
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // packages.add(new MyReactNativePackage());
          packages.add(new CachePackage());
          packages.add(new LyricPackage());
          packages.add(new UtilsPackage());
          packages.add(new CryptoPackage());
          packages.add(new UserApiPackage());
          packages.add(new WidgetPackage());
          packages.add(new MusicRecognitionPackage());
          packages.add(new ProxyPackage());
          packages.add(new QmcPackage());
          packages.add(new MediaStorePackage());
          packages.add(new AudioFxPackage());
          packages.add(new AudioQualityPackage());
          packages.add(new AmDecryptPackage());
          packages.add(new FontPackage());
          packages.add(new BlurBackdropPackage());
          packages.add(new LiquidGlassPackage());
          return packages;
        }

        @Override
        protected String getJSMainModuleName() {
          return "index";
        }

        @Override
        protected boolean isNewArchEnabled() {
          return BuildConfig.IS_NEW_ARCHITECTURE_ENABLED;
        }

        @Override
        protected Boolean isHermesEnabled() {
          return BuildConfig.IS_HERMES_ENABLED;
        }
      };

  @Override
  public ReactNativeHost getReactNativeHost() {
    return mReactNativeHost;
  }

  @Override
  public void onCreate() {
    super.onCreate();
    MusicService.setPlaybackStoppedListener(() -> MusicWidgetProvider.resetPlaybackState(this));
    // Recover stale RemoteViews if the previous process was killed without service teardown.
    MusicWidgetProvider.resetPlaybackState(this);
    android.util.Log.i("LX_LIFECYCLE", "MainApplication onCreate pid=" + android.os.Process.myPid());
    // Main-thread stall watchdog: dumps the main thread stack to logcat when it stalls >2s.
    // Diagnoses the 8-10s freezes reported during URL fetching (song link getting text shown).
    MainThreadWatchdog.start();
    Thread.UncaughtExceptionHandler systemHandler = Thread.getDefaultUncaughtExceptionHandler();
    Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
      android.util.Log.e("LX_CRASH", "Uncaught exception thread=" + thread.getName(), error);
      android.util.Log.e("LX_CRASH", "Process will terminate after uncaught exception");
      if (systemHandler != null) {
        systemHandler.uncaughtException(thread, error);
      } else {
        android.os.Process.killProcess(android.os.Process.myPid());
        System.exit(10);
      }
    });

    if (BuildConfig.IS_NEW_ARCHITECTURE_ENABLED) {
      DefaultNewArchitectureEntryPoint.load();
    }
    // Flipper is not initialized here on purpose: the dependency is excluded when
    // NO_FLIPPER=1, so any reference to com.facebook.react.flipper in this source
    // set breaks that build. The env check that used to sit here also never fired
    // on a device, where the build-time environment variable does not exist.
  }
}
