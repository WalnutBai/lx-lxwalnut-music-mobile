import { forwardRef, useImperativeHandle, useRef, useState, useCallback } from 'react'
import { ActivityIndicator, Dimensions, StyleSheet, TouchableOpacity, View } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import Video, { type VideoRef } from 'react-native-video'
import settingState from '@/store/setting/state'
import {
  setScreenOrientation,
  setSystemBarsHidden,
  setSystemBarsVisibility,
} from '@/utils/nativeModules/utils'

export interface VideoPlayerModalType {
  show: (url: string) => void
}

export default forwardRef<VideoPlayerModalType, {}>((props, ref) => {
  const videoRef = useRef<VideoRef>(null)
  const modalRef = useRef<ModalType>(null)
  const fullscreenRef = useRef(false)
  const previousOrientationRef = useRef<'landscape' | 'portrait'>('portrait')
  const [videoUrl, setVideoUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [showControls, setShowControls] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const restoreScreen = useCallback(() => {
    if (!fullscreenRef.current) return
    fullscreenRef.current = false
    setIsFullscreen(false)
    setScreenOrientation(previousOrientationRef.current)
    setSystemBarsVisibility(
      settingState.setting['common.hideNavigationBar'] === true,
      settingState.setting['common.hideStatusBar'] === true
    )
  }, [])

  useImperativeHandle(ref, () => ({
    show(url) {
      setVideoUrl(url)
      setLoading(true)
      setShowControls(false)
      modalRef.current?.setVisible(true)
    },
  }))

  const handleClose = useCallback(() => {
    videoRef.current?.dismissFullscreenPlayer()
    restoreScreen()
    modalRef.current?.setVisible(false)
  }, [restoreScreen])

  const handleModalHide = useCallback(() => {
    videoRef.current?.dismissFullscreenPlayer()
    restoreScreen()
    setVideoUrl('')
    setLoading(true)
  }, [restoreScreen])

  const handleFullscreenPresent = useCallback(() => {
    const { width, height } = Dimensions.get('window')
    previousOrientationRef.current = width > height ? 'landscape' : 'portrait'
    fullscreenRef.current = true
    setIsFullscreen(true)
    setScreenOrientation('landscape')
    setSystemBarsHidden(true)
  }, [])

  const handleFullscreenPresented = useCallback(() => {
    setSystemBarsHidden(true)
  }, [])

  const toggleControls = useCallback(() => {
    setShowControls((visible) => !visible)
  }, [])

  return (
    <Modal ref={modalRef} onHide={handleModalHide} statusBarPadding={false} bgHide={true}>
      <View style={styles.container}>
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
            resizeMode={isFullscreen ? 'cover' : 'contain'}
            onFullscreenPlayerWillPresent={handleFullscreenPresent}
            onFullscreenPlayerDidPresent={handleFullscreenPresented}
            onFullscreenPlayerDidDismiss={restoreScreen}
            onLoadStart={() => setLoading(true)}
            onLoad={() => setLoading(false)}
            onPress={showControls ? toggleControls : undefined}
            onError={(error) => {
              console.error('Video Error:', error)
              handleClose()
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
    </Modal>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
  },
  video: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
  },
  loading: {
    position: 'absolute',
  },
  touchableOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
  },
})
