import { memo, useContext, useEffect, useMemo } from 'react'
import { View, useWindowDimensions } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { usePlayerMusicInfo, useIsPlay } from '@/store/player/hook'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { createStyle } from '@/utils/tools'
import { HEADER_HEIGHT_RAW } from './components/Header'
import { BTN_WIDTH_RAW } from './MoreBtn/Btn'
import { marginLeftRaw } from './constant'
import Image from '@/components/common/Image'
import { useStatusbarHeight } from '@/store/common/hook'

import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import { PlayDetailVisibilityContext } from '../visibility'
import usePageScale from './usePageScale'

const SPIN_DURATION = 25000

export default memo(({ componentId }: { componentId: string }) => {
  const musicInfo = usePlayerMusicInfo()
  const { width: winWidth, height: winHeight } = useWindowDimensions()
  const { s } = usePageScale()
  const statusBarHeight = useStatusbarHeight()
  const isPlay = useIsPlay()
  const isCoverSpin = usePlayDetailProfileValue('playDetail.isCoverSpin')
  const canSpin = useContext(PlayDetailVisibilityContext) && isPlay && isCoverSpin
  const coverSizeRaw = usePlayDetailProfileValue('playDetail.style.coverSize')
  const coverSize = typeof coverSizeRaw === 'number' && !isNaN(coverSizeRaw) ? coverSizeRaw : 100
  const coverRadius = usePlayDetailProfileValue('playDetail.style.coverRadius')
  const spin = useSharedValue(0)

  useEffect(() => {
    if (canSpin) {
      spin.value = withRepeat(withTiming(1, { duration: SPIN_DURATION, easing: Easing.linear }), -1)
    } else {
      cancelAnimation(spin)
    }
  }, [canSpin, spin])

  useEffect(() => {
    cancelAnimation(spin)
    spin.value = 0
    if (canSpin) {
      spin.value = withRepeat(withTiming(1, { duration: SPIN_DURATION, easing: Easing.linear }), -1)
    }
  }, [musicInfo.id, isCoverSpin])

  useEffect(() => {
    return () => {
      cancelAnimation(spin)
    }
  }, [spin])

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

  const spinStyle = useAnimatedStyle(() => ({
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: imageContainerStyle.borderRadius,
    transform: [{ rotate: `${spin.value * 360}deg` }],
  }))

  let contentHeight = (winHeight - statusBarHeight - s(HEADER_HEIGHT_RAW)) * 0.66
  contentHeight -= contentHeight * (global.lx.fontSize - 1) * 0.2

  return (
    <View style={{ ...styles.container, height: contentHeight }}>
      <View style={[styles.content, imageContainerStyle, { overflow: 'hidden' }]}>
        <Animated.View style={spinStyle}>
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
