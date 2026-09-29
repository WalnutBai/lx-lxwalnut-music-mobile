import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Animated, Easing, StyleSheet, View } from 'react-native'
import { useIsPlay, usePlayerMusicInfo } from '@/store/player/hook'
import { getIconSize, getPlayerBarScale } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import Image from '@/components/common/Image'
import CircularProgress from './CircularProgress'
import { useSettingValue } from '@/store/setting/hook'
import { setLoadErrorPicUrl, setMusicInfo } from '@/core/player/playInfo'

const PROGRESS_STROKE = 2
const PROGRESS_GAP = 1

const styles = StyleSheet.create({
  image: {
    borderRadius: 2,
  },
  circularWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'visible',
  },
})

export default () => {
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const isCoverCircular = useSettingValue('player.isCoverCircular')
  // 封面尺寸动态化：getIconSize（1.3 封顶，与文字同档）× 底栏二次阻尼系数。
  // 手机（≤869dp）系数=1，与原 scaleSizeH(46) 结果一致（同曲线同取整）；
  // 大屏上原 scaleSizeH 走 3.1 曲线导致封面巨大、比例失衡，改此曲线收敛。
  const { width } = useWindowSize()
  const picHeight = Math.round(getIconSize(46) * getPlayerBarScale(width))
  const circularPic = picHeight - (PROGRESS_STROKE + PROGRESS_GAP) * 2

  // 旋转动画
  const spinValue = useRef(new Animated.Value(0)).current
  const animationRef = useRef<Animated.CompositeAnimation | null>(null)
  const isAnimating = useRef(false)

  const createAnimation = useCallback(
    (value: number) => {
      return Animated.timing(spinValue, {
        toValue: 1,
        duration: 25000 * (1 - value),
        easing: Easing.linear,
        useNativeDriver: true,
      })
    },
    [spinValue]
  )

  const startAnimation = useCallback(() => {
    if (isAnimating.current || !isCoverCircular) return
    isAnimating.current = true
    spinValue.stopAnimation((value) => {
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

  const handleError = useCallback((url: string | number) => {
    setLoadErrorPicUrl(url as string)
    setMusicInfo({
      pic: null,
    })
  }, [])

  const imageStyle = isCoverCircular
    ? [styles.image, { width: circularPic, height: circularPic, borderRadius: circularPic / 2 }]
    : [styles.image, { width: picHeight, height: picHeight }]

  const animatedStyle = useMemo(
    () => ({
      transform: [{ rotate: spin }],
      borderRadius: circularPic / 2,
      width: circularPic,
      height: circularPic,
    }),
    [spin, circularPic]
  )

  return isCoverCircular ? (
    <View style={[styles.circularWrapper, { width: picHeight, height: picHeight }]}>
      <Animated.View style={animatedStyle}>
        <Image
          url={musicInfo.pic}
          nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_pic}
          style={imageStyle}
          onError={handleError}
        />
      </Animated.View>
      <CircularProgress size={picHeight} strokeWidth={PROGRESS_STROKE} />
    </View>
  ) : (
    <Image
      url={musicInfo.pic}
      nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_pic}
      style={imageStyle}
      onError={handleError}
    />
  )
}
