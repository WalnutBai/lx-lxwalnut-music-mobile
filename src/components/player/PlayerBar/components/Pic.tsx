import { memo, useCallback, useEffect, useMemo, useRef } from 'react'
import { Animated, Easing, StyleSheet, TouchableOpacity, View } from 'react-native'
import { navigations } from '@/navigation'
import { useIsPlay, usePlayerMusicInfo } from '@/store/player/hook'
import { scaleSizeH } from '@/utils/pixelRatio'
import commonState from '@/store/common/state'
import playerState from '@/store/player/state'
import { LIST_IDS, NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import Image from '@/components/common/Image'
import CircularProgress from './CircularProgress'
import { useSettingValue } from '@/store/setting/hook'
import { setLoadErrorPicUrl, setMusicInfo } from '@/core/player/playInfo'

const PIC_HEIGHT = scaleSizeH(46)
const PROGRESS_STROKE = 2
const PROGRESS_GAP = 1
const CIRCULAR_PIC = PIC_HEIGHT - (PROGRESS_STROKE + PROGRESS_GAP) * 2

const styles = StyleSheet.create({
  image: {
    width: PIC_HEIGHT,
    height: PIC_HEIGHT,
    borderRadius: 2,
  },
  imageCircular: {
    width: CIRCULAR_PIC,
    height: CIRCULAR_PIC,
    borderRadius: CIRCULAR_PIC / 2,
  },
  circularWrapper: {
    width: PIC_HEIGHT,
    height: PIC_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'visible',
  },
})

export default ({ isHome }: { isHome: boolean }) => {
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const isCoverCircular = useSettingValue('player.isCoverCircular')
  const longPressedRef = useRef(false)

  // 旋转动画
  const spinValue = useRef(new Animated.Value(0)).current
  const animationRef = useRef<Animated.CompositeAnimation | null>(null)
  const isAnimating = useRef(false)

  const createAnimation = useCallback((value: number) => {
    return Animated.timing(spinValue, {
      toValue: 1,
      duration: 25000 * (1 - value),
      easing: Easing.linear,
      useNativeDriver: true,
    })
  }, [spinValue])

  const startAnimation = useCallback(() => {
    if (isAnimating.current || !isCoverCircular) return
    isAnimating.current = true
    spinValue.stopAnimation(value => {
      animationRef.current = createAnimation(value)
      animationRef.current?.start(({ finished }) => {
        if (finished && isAnimating.current) {
          spinValue.setValue(0)
          isAnimating.current = false
          startAnimation()
        }
      })
    })
  }, [spinValue, createAnimation, isCoverCircular])

  const stopAnimation = useCallback(() => {
    if (!isAnimating.current) return
    isAnimating.current = false
    animationRef.current?.stop()
    animationRef.current = null
    spinValue.stopAnimation()
  }, [spinValue])

  useEffect(() => {
    if (isPlay && isCoverCircular) {
      startAnimation()
    } else {
      stopAnimation()
      if (!isCoverCircular) {
        spinValue.setValue(0)
      }
    }
  }, [isPlay, isCoverCircular, startAnimation, stopAnimation, spinValue])

  useEffect(() => {
    stopAnimation()
    spinValue.setValue(0)
    if (isPlay && isCoverCircular) {
      startAnimation()
    }
  }, [musicInfo.musicInfo?.id, isCoverCircular, startAnimation, stopAnimation, spinValue])

  useEffect(() => {
    return () => {
      stopAnimation()
    }
  }, [stopAnimation])

  const spin = spinValue.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  })

  const handlePress = () => {
    if (longPressedRef.current) {
      longPressedRef.current = false
      return
    }
    if (!musicInfo.id) return
    navigations.pushPlayDetailScreen(commonState.componentIds[commonState.componentIds.length - 1]?.id!)
  }

  const handleLongPress = () => {
    longPressedRef.current = true
    if (!isHome) return
    const listId = playerState.playMusicInfo.listId
    if (!listId || listId == LIST_IDS.DOWNLOAD) return
    global.app_event.jumpListPosition()
  }

  const handleError = useCallback((url: string | number) => {
    setLoadErrorPicUrl(url as string)
    setMusicInfo({
      pic: null,
    })
  }, [])

  const imageStyle = isCoverCircular ? styles.imageCircular : styles.image

  const animatedStyle = useMemo(() => ({
    transform: [{ rotate: spin }],
    borderRadius: CIRCULAR_PIC / 2,
    width: CIRCULAR_PIC,
    height: CIRCULAR_PIC,
  }), [spin])

  const picSize = PIC_HEIGHT

  return (
    <TouchableOpacity onLongPress={handleLongPress} onPress={handlePress} activeOpacity={0.7}>
      {isCoverCircular ? (
        <View style={styles.circularWrapper}>
          <Animated.View style={animatedStyle}>
            <Image
              url={musicInfo.pic}
              nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_pic}
              style={imageStyle}
              onError={handleError}
            />
          </Animated.View>
          <CircularProgress size={picSize} strokeWidth={PROGRESS_STROKE} />
        </View>
      ) : (
        <Image
          url={musicInfo.pic}
          nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_pic}
          style={imageStyle}
          onError={handleError}
        />
      )}
    </TouchableOpacity>
  )
}
