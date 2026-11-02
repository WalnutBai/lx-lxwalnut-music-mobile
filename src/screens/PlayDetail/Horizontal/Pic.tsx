import { memo, useEffect, useMemo, useRef, useCallback } from 'react'
import { Animated, Easing, View, useWindowDimensions } from 'react-native'
import { usePlayerMusicInfo, useIsPlay } from '@/store/player/hook'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { createStyle } from '@/utils/tools'
import { HEADER_HEIGHT_RAW } from './components/Header'
import { BTN_WIDTH_RAW } from './MoreBtn/Btn'
import { marginLeftRaw } from './constant'
import Image from '@/components/common/Image'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import usePageScale from './usePageScale'

export default memo(({ componentId }: { componentId: string }) => {
  const musicInfo = usePlayerMusicInfo()
  const { width: winWidth, height: winHeight } = useWindowDimensions()
  const { s } = usePageScale()
  const statusBarHeight = useStatusbarHeight()
  const isPlay = useIsPlay()
  const isCoverSpin = usePlayDetailProfileValue('playDetail.isCoverSpin')
  const coverSizeRaw = usePlayDetailProfileValue('playDetail.style.coverSize')
  const coverSize = typeof coverSizeRaw === 'number' && !isNaN(coverSizeRaw) ? coverSizeRaw : 100
  const coverRadius = usePlayDetailProfileValue('playDetail.style.coverRadius')
  const spinValue = useRef(new Animated.Value(0)).current
  const animationRef = useRef<Animated.CompositeAnimation | null>(null)
  const isAnimating = useRef(false)
  const animTokenRef = useRef(0)
  const isUnmounted = useRef(false)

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
    if (isAnimating.current || !isCoverSpin || isUnmounted.current) return
    isAnimating.current = true
    const token = ++animTokenRef.current
    spinValue.stopAnimation((value) => {
      if (isUnmounted.current || token !== animTokenRef.current || !isAnimating.current) return
      animationRef.current = createAnimation(value)
      animationRef.current.start(({ finished }) => {
        if (finished && isAnimating.current && !isUnmounted.current) {
          spinValue.setValue(0)
          isAnimating.current = false
          startAnimation()
        }
      })
    })
  }, [spinValue, createAnimation, isCoverSpin])

  const stopAnimation = useCallback(() => {
    animTokenRef.current++
    if (!isAnimating.current) return
    isAnimating.current = false
    animationRef.current?.stop()
    animationRef.current = null
    spinValue.stopAnimation()
  }, [spinValue])

  useEffect(() => {
    if (isPlay && isCoverSpin) {
      startAnimation()
    } else {
      stopAnimation()
    }
  }, [isPlay, isCoverSpin, startAnimation, stopAnimation])

  useEffect(() => {
    stopAnimation()
    spinValue.setValue(0)
    if (isPlay && isCoverSpin) {
      startAnimation()
    }
  }, [musicInfo.id, isCoverSpin, startAnimation, stopAnimation, spinValue])

  useEffect(() => {
    return () => {
      isUnmounted.current = true
      stopAnimation()
    }
  }, [stopAnimation])

  const spin = spinValue.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  })

  const imageContainerStyle = useMemo(() => {
    const marginLeft = s(marginLeftRaw)
    const btnWidth = s(BTN_WIDTH_RAW)
    const headerHeight = s(HEADER_HEIGHT_RAW)
    let baseWidth = Math.min(
      (winWidth * 0.45 - marginLeft - btnWidth) * 0.76,
      (winHeight - statusBarHeight - headerHeight) * 0.62
    )
    baseWidth -= baseWidth * (global.lx.fontSize - 1) * 0.3
    const imgWidth = baseWidth * (coverSize / 100)
    const radius = isCoverSpin ? imgWidth / 2 : coverRadius
    return {
      width: imgWidth,
      height: imgWidth,
      borderRadius: radius,
      elevation: 3,
      opacity: 1,
      backgroundColor: 'transparent',
      overflow: 'hidden',
    }
  }, [winWidth, winHeight, statusBarHeight, isCoverSpin, coverSize, coverRadius, s])

  const imageStyle = useMemo(
    () =>
      ({
        width: '100%',
        height: '100%',
        borderRadius: imageContainerStyle.borderRadius,
      }) as any,
    [imageContainerStyle.borderRadius]
  )

  let contentHeight = (winHeight - statusBarHeight - s(HEADER_HEIGHT_RAW)) * 0.66
  contentHeight -= contentHeight * (global.lx.fontSize - 1) * 0.2

  return (
    <View style={{ ...styles.container, height: contentHeight }}>
      <View style={[styles.content, imageContainerStyle, { overflow: 'hidden' }]}>
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            borderRadius: imageContainerStyle.borderRadius,
            transform: [{ rotate: spin }],
          }}
        >
          <Image
            url={musicInfo.pic}
            nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_pic}
            style={imageStyle}
          />
        </Animated.View>
      </View>
    </View>
  )
})

const styles = createStyle({
  container: {
    flexShrink: 1,
    flexGrow: 0,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  content: {
    backgroundColor: 'rgba(0,0,0,0)',
  },
})
