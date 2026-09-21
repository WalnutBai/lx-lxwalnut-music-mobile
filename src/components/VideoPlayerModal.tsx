import { forwardRef, useEffect, useImperativeHandle, useRef, useState, useCallback } from 'react'
import { ActivityIndicator, BackHandler, Dimensions, PixelRatio, StyleSheet, TouchableOpacity, View } from 'react-native'
import Video, { type VideoRef } from 'react-native-video'
import settingState from '@/store/setting/state'
import { getCutoutLeftPx, setScreenOrientation, setSystemBarsHidden, setSystemBarsVisibility } from '@/utils/nativeModules/utils'

export interface VideoPlayerModalType {
  show: (url: string) => void
}

export default forwardRef<VideoPlayerModalType, {}>((props, ref) => {
  const videoRef = useRef<VideoRef>(null)
  const fullscreenRef = useRef(false)
  const previousOrientationRef = useRef<'landscape' | 'portrait'>('portrait')
  const orientationTimerRef = useRef<NodeJS.Timeout | null>(null)
  const orientationListenerRef = useRef<{ remove: () => void } | null>(null)
  const [videoUrl, setVideoUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [showControls, setShowControls] = useState(false)
  const [visible, setVisible] = useState(false)
  const [cutoutLeft, setCutoutLeft] = useState(() => {
    const screen = Dimensions.get('screen')
    const window = Dimensions.get('window')
    return Math.max(0, screen.width - window.width)
  })
  useEffect(() => {
    const updateCutout = () => {
      void getCutoutLeftPx().then((px) => {
        setCutoutLeft(px > 0 ? Math.round(px / PixelRatio.get()) : 0)
      })
    }
    updateCutout()
    const subscription = Dimensions.addEventListener('change', updateCutout)
    return () => subscription.remove()
  }, [])

  const clearOrientationWait = useCallback(() => {
    orientationListenerRef.current?.remove()
    orientationListenerRef.current = null
    clearTimeout(orientationTimerRef.current)
    orientationTimerRef.current = null
  }, [])

  const restoreScreen = useCallback(() => {
    clearOrientationWait()
    if (!fullscreenRef.current) return
    fullscreenRef.current = false
    setScreenOrientation(previousOrientationRef.current)
    setSystemBarsVisibility(
      settingState.setting['common.hideNavigationBar'] === true,
      settingState.setting['common.hideStatusBar'] === true
    )
  }, [clearOrientationWait])

  const enterFullscreen = useCallback(() => {
    const { width, height } = Dimensions.get('window')
    previousOrientationRef.current = width > height ? 'landscape' : 'portrait'
    fullscreenRef.current = true
    setScreenOrientation('landscape')
    setSystemBarsHidden(true)
  }, [])

  const close = useCallback(() => {
    videoRef.current?.dismissFullscreenPlayer()
    setVisible(false)
    setVideoUrl('')
    setLoading(true)
    restoreScreen()
  }, [restoreScreen])

  useImperativeHandle(
    ref,
    () => ({
      show(url) {
        clearOrientationWait()
        setVideoUrl(url)
        setLoading(true)
        setShowControls(false)
        setVisible(true)
      },
    }),
    [clearOrientationWait]
  )

  useEffect(() => {
    if (!visible) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      close()
      return true
    })
    return () => subscription.remove()
  }, [close, visible])

  useEffect(() => () => {
    clearOrientationWait()
    restoreScreen()
  }, [clearOrientationWait, restoreScreen])

  const toggleControls = useCallback(() => {
    setShowControls((current) => !current)
  }, [])

  if (!visible) return null

  return (
    <View style={[styles.overlay, { left: -cutoutLeft, right: -cutoutLeft }]}>
      {videoUrl ? (
        <Video
          ref={videoRef}
          source={{ uri: videoUrl }}
          style={styles.video}
          controls={showControls}
          controlsStyles={{
            hideFullscreen: false,
            hideNavigationBarOnFullScreenMode: true,
            hideNotificationBarOnFullScreenMode: true,
          }}
          fullscreenOrientation="landscape"
          fullscreenAutorotate={false}
          resizeMode="contain"
          onFullscreenPlayerWillPresent={enterFullscreen}
          onFullscreenPlayerDidPresent={() => setSystemBarsHidden(true)}
          onFullscreenPlayerDidDismiss={restoreScreen}
          onLoadStart={() => setLoading(true)}
          onLoad={() => setLoading(false)}
          onPress={showControls ? toggleControls : undefined}
          onError={(error) => {
            console.error('Video Error:', error instanceof Error ? error.message : error)
            close()
          }}
        />
      ) : null}
      {!showControls && (
        <TouchableOpacity
          style={styles.touchableOverlay}
          activeOpacity={1}
          onPress={toggleControls}
        />
      )}
      {loading && <ActivityIndicator style={styles.loading} size="large" color="#FFF" />}
    </View>
  )
})

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    elevation: 9999,
    backgroundColor: '#000',
  },
  video: {
    ...StyleSheet.absoluteFillObject,
  },
  loading: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  touchableOverlay: {
    ...StyleSheet.absoluteFillObject,
  },
})
