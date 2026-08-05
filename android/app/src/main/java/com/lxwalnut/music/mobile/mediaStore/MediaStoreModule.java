package com.lxwalnut.music.mobile.mediaStore;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.provider.Settings;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

public class MediaStoreModule extends ReactContextBaseJavaModule {

  public MediaStoreModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "MediaStoreModule";
  }

  /**
   * 查询系统媒体库中的全部音频文件
   * 返回数组，每项包含：id / path(绝对路径) / name / singer / album / albumId / duration(秒) / size
   */
  @ReactMethod
  public void getAudioFiles(Promise promise) {
    try {
      ContentResolver resolver = getReactApplicationContext().getContentResolver();
      Uri collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
      String[] projection = {
          MediaStore.Audio.Media._ID,
          MediaStore.Audio.Media.DATA,
          MediaStore.Audio.Media.TITLE,
          MediaStore.Audio.Media.ARTIST,
          MediaStore.Audio.Media.ALBUM,
          MediaStore.Audio.Media.ALBUM_ID,
          MediaStore.Audio.Media.DURATION,
          MediaStore.Audio.Media.SIZE
      };
      // 只查标记为音乐的条目，避免铃声/通知音混入
      String selection = MediaStore.Audio.Media.IS_MUSIC + " != 0";
      WritableArray result = Arguments.createArray();
      try (Cursor cursor = resolver.query(
          collection, projection, selection, null, MediaStore.Audio.Media.DATE_ADDED + " DESC")) {
        if (cursor != null) {
          while (cursor.moveToNext()) {
            WritableMap m = Arguments.createMap();
            m.putString("id", cursor.getString(0));
            m.putString("path", cursor.getString(1));
            m.putString("name", cursor.getString(2));
            m.putString("singer", cursor.getString(3));
            m.putString("album", cursor.getString(4));
            m.putString("albumId", cursor.getString(5));
            m.putDouble("duration", cursor.isNull(6) ? 0 : cursor.getLong(6) / 1000.0);
            m.putDouble("size", cursor.isNull(7) ? 0 : cursor.getLong(7));
            result.pushMap(m);
          }
        }
      }
      promise.resolve(result);
    } catch (Exception e) {
      promise.reject("-1", e.getMessage());
    }
  }

  /**
   * 跳转系统应用详情设置页（用户可在此授权存储权限）
   */
  @ReactMethod
  public void openAppSettings() {
    try {
      Intent intent = new Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.parse("package:" + getReactApplicationContext().getPackageName()));
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getReactApplicationContext().startActivity(intent);
    } catch (Exception ignored) {
    }
  }

  /**
   * 按专辑 ID 查询专辑封面（ALBUM_ART）路径，无封面返回 null
   */
  @ReactMethod
  public void getAlbumArt(String albumId, Promise promise) {
    try {
      ContentResolver resolver = getReactApplicationContext().getContentResolver();
      Uri albumsUri = MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI;
      String art = null;
      try (Cursor cursor = resolver.query(
          albumsUri,
          new String[]{MediaStore.Audio.Albums.ALBUM_ART},
          MediaStore.Audio.Albums._ID + "=?",
          new String[]{albumId},
          null)) {
        if (cursor != null && cursor.moveToFirst()) {
          art = cursor.getString(0);
        }
      }
      if (art == null) {
        promise.resolve(null);
      } else {
        promise.resolve(art);
      }
    } catch (Exception e) {
      promise.reject("-1", e.getMessage());
    }
  }
}
