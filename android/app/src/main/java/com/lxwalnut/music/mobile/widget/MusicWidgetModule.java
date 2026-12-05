package com.lxwalnut.music.mobile.widget;



import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

public class MusicWidgetModule extends ReactContextBaseJavaModule {

    private final ReactApplicationContext reactContext;

    MusicWidgetModule(ReactApplicationContext reactContext) {
        super(reactContext);
        this.reactContext = reactContext;
    }

    @Override
    public String getName() {
        return "MusicWidgetModule";
    }

    /**
     * Update the widget with current playback info.
     * Called from JS whenever metadata or play state changes.
     */
    @ReactMethod
    public void updateWidget(String title, String artist, String album, boolean isPlaying, String artworkUrl, double position, double duration, Promise promise) {
        try {
            MusicWidgetProvider.updateAllWidgets(reactContext, title, artist, album, isPlaying, artworkUrl, position, duration);
            promise.resolve(null);
        } catch (Exception e) {
            promise.reject("ERR", e.getMessage());
        }
    }

}
