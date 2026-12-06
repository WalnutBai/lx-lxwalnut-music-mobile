import { memo, useRef, useEffect } from 'react'
import { View, StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { Icon } from '@/components/common/Icon'
import { pop } from '@/navigation'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo } from '@/store/player/hook'

import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT, NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import commonState from '@/store/common/state'
import SettingPopup, { type SettingPopupType } from '../../components/SettingPopup'

import { useStatusbarHeight, useBgPic } from '@/store/common/hook'
import { useWindowDimensions } from 'react-native'

import StatusBar from '@/components/common/StatusBar'

import useCoverLuminance from '@/utils/hooks/useCoverLuminance'
import PlaybackSourceQuality from '../../components/PlaybackSourceQuality'
import TransitionGuardView from '../../components/TransitionGuardView'
import { ImmersiveEntryButton } from './Btn'
const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)
const ICON_SIZE = 22
const BACK_ICON_SIZE = 24
const DOT_ACTIVE_WIDTH = scaleSizeW(18)
const DOT_INACTIVE_WIDTH = scaleSizeW(8)
const DOT_HEIGHT = scaleSizeW(8)
const DOT_BORDER_RADIUS = DOT_HEIGHT / 2

const AnimatedIndicatorDot = ({ isActive, color }: { isActive: boolean; color: string }) => {
  const dotWidth = useSharedValue(isActive ? DOT_ACTIVE_WIDTH : DOT_INACTIVE_WIDTH)
  const dotOpacity = useSharedValue(isActive ? 1 : 0.7)

  useEffect(() => {
    const spring = { damping: 14, stiffness: 180 }
    dotWidth.value = withSpring(isActive ? DOT_ACTIVE_WIDTH : DOT_INACTIVE_WIDTH, spring)
    dotOpacity.value = withSpring(isActive ? 1 : 0.7, spring)
  }, [isActive, dotWidth, dotOpacity])

  const dotStyle = useAnimatedStyle(() => ({
    width: dotWidth.value,
    opacity: dotOpacity.value,
  }))

  return (
    <Animated.View
      style={[
        {
          height: DOT_HEIGHT,
          borderRadius: DOT_BORDER_RADIUS,
          backgroundColor: color,
        },
        dotStyle,
      ]}
    />
  )
}

const HeaderNew = memo(
  ({ pageIndex, pageCount = 2, onEnterImmersive }: {
    pageIndex?: number; pageCount?: 2 | 3; onEnterImmersive?: () => void
  }) => {
    const popupRef = useRef<SettingPopupType>(null)
    const statusBarHeight = useStatusbarHeight()
    const theme = useTheme()
    const { width: winWidth } = useWindowDimensions()
    const playMusicInfo = usePlayMusicInfo()
    const back = () => {
      const compId = commonState.componentIds[commonState.componentIds.length - 1]?.id
      if (compId) void pop(compId)
    }
    const showSetting = () => {
      popupRef.current?.show()
    }
    const bgPic = useBgPic()
    const coverIconColor = useCoverLuminance(bgPic)
    const iconColor = coverIconColor ?? (theme.isDark ? theme['c-font'] : theme['c-primary'])
    const activeIndex = pageIndex ?? 0
    const isThreePage = pageCount === 3

    const sideAreaWidth = winWidth * 0.2
    const iconGap = scaleSizeW(12)
    const dotGap = scaleSizeW(8)
    const containerPadding = scaleSizeW(10)
    const indicatorWidth = DOT_ACTIVE_WIDTH + (pageCount - 1) * (DOT_INACTIVE_WIDTH + dotGap)

    return (
      <TransitionGuardView
        style={{ height: HEADER_HEIGHT + statusBarHeight, paddingTop: statusBarHeight }}
        nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}
      >
        <StatusBar />
        <View style={[styles.containerNew, { paddingHorizontal: containerPadding }]}>
          <View style={[styles.leftArea, { width: sideAreaWidth }]}>
            <Icon name="chevron-left" color={iconColor} size={BACK_ICON_SIZE} onPress={back} />
          </View>
          {onEnterImmersive && (
            <View
              pointerEvents="box-none"
              style={[styles.immersiveEntrySlot, {
                left: containerPadding + scaleSizeW(BACK_ICON_SIZE),
                right: (winWidth + indicatorWidth) / 2,
              }]}
            >
              <ImmersiveEntryButton color={iconColor} onPress={onEnterImmersive} />
            </View>
          )}
          <View style={styles.centerArea}>
            <View style={[styles.pageIndicator, { gap: dotGap }]}>
              <AnimatedIndicatorDot isActive={activeIndex === 0} color={iconColor} />
              <AnimatedIndicatorDot isActive={activeIndex === 1} color={iconColor} />
              {isThreePage ? (
                <AnimatedIndicatorDot isActive={activeIndex === 2} color={iconColor} />
              ) : null}
            </View>
          </View>
          <View style={[styles.rightArea, { width: sideAreaWidth, gap: iconGap }]}>
            <PlaybackSourceQuality />
            <Icon name="slider" color={iconColor} size={ICON_SIZE} onPress={showSetting} />
          </View>
        </View>
        <SettingPopup ref={popupRef} direction="vertical" />
      </TransitionGuardView>
    )
  }
)

export default HeaderNew

const styles = StyleSheet.create({
  containerNew: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: '100%',
  },
  leftArea: {
    alignItems: 'flex-start',
  },
  immersiveEntrySlot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    alignItems: 'center',
  },
  centerArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightArea: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  pageIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sourceLabel: {
    fontSize: 12,
    fontWeight: 'bold',
  },
})
