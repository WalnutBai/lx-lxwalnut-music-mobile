# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Add any project specific keep options here:

-keep class com.reactnativenavigation.views.element.animators.** { *; }
# -keepclassmembers class com.reactnativenavigation.views.element.animators.** { *; }

-keep class org.jaudiotagger.tag.** { *; }

-keep public class com.dylanvann.fastimage.* {*;}
-keep public class com.dylanvann.fastimage.** {*;}
-keep public class * implements com.bumptech.glide.module.GlideModule
-keep public class * extends com.bumptech.glide.module.AppGlideModule
-keep public enum com.bumptech.glide.load.ImageHeaderParser$** {
  **[] $VALUES;
  public *;
}

# React Native networking/blob modules - prevent R8 OOM optimization
-keep class com.facebook.react.modules.network.** { *; }
-keep class com.facebook.react.modules.blob.** { *; }
-keep class okhttp3.** { *; }
-keep class okio.** { *; }

# Keep custom Equalizer native module and audio-session accessors so R8
# does not strip/obfuscate them (they are discovered via the TrackPlayer ReactPackage)
-keep class com.guichaguri.trackplayer.module.EqualizerModule { *; }
-keep class com.guichaguri.trackplayer.module.MusicModule { *; }
-keep class com.guichaguri.trackplayer.service.player.ExoPlayback { *; }

# Keep the app-side audio effects (BassBoost/Virtualizer/Loudness/Reverb/etc.)
# native module. Without this, R8 obfuscates the @ReactMethod names and the RN
# JS bridge (NativeModules.AudioFxModule.setBassEnabled/...) can no longer find
# them, so bass/stereo-width/etc. silently die in release builds.
-keep class com.lxwalnut.music.mobile.audiofx.AudioFxModule { *; }
-keep class com.lxwalnut.music.mobile.audiofx.AudioFxPackage { *; }

# AM FairPlay fMP4 decryption: JNI symbol names are derived from the class and
# native method names, so both must survive R8 unchanged.
-keep class com.lxwalnut.music.mobile.amdecrypt.** { *; }

-keep class com.shopify.reactnative.skia.** { *; }
-keep class com.facebook.jni.** { *; }
