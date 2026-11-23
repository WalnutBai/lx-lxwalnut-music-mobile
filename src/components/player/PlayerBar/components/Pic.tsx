import { useCallback, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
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
const SPIN_DURATION = 25000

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
  const { width } = useWindowSize()
  const picHeight = Math.round(getIconSize(46) * getPlayerBarScale(width))
  const circularPic = picHeight - (PROGRESS_STROKE + PROGRESS_GAP) * 2

  const spin = useSharedValue(0)

  useEffect(() => {
    if (isPlay && isCoverCircular) {
      spin.value = withRepeat(withTiming(1, { duration: SPIN_DURATION, easing: Easing.linear }), -1)
    } else {
      cancelAnimation(spin)
      if (!isCoverCircular) spin.value = 0
    }
  }, [isPlay, isCoverCircular, spin])

  useEffect(() => {
    cancelAnimation(spin)
    spin.value = 0
    if (isPlay && isCoverCircular) {
      spin.value = withRepeat(withTiming(1, { duration: SPIN_DURATION, easing: Easing.linear }), -1)
    }
  }, [musicInfo.musicInfo?.id, isCoverCircular])

  useEffect(() => {
    return () => {
      cancelAnimation(spin)
    }
  }, [spin])

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value * 360}deg` }],
    borderRadius: circularPic / 2,
    width: circularPic,
    height: circularPic,
  }))

  const handleError = useCallback((url: string | number) => {
    setLoadErrorPicUrl(url as string)
    setMusicInfo({
      pic: null,
    })
  }, [])

  const imageStyle = isCoverCircular
    ? [styles.image, { width: circularPic, height: circularPic, borderRadius: circularPic / 2 }]
    : [styles.image, { width: picHeight, height: picHeight }]

  return isCoverCircular ? (
    <View style={[styles.circularWrapper, { width: picHeight, height: picHeight }]}>
      <Animated.View style={spinStyle}>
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
