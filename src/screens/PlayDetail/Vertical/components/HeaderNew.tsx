import { memo, useRef, useCallback, useMemo, useEffect } from 'react'
import { View, StyleSheet, TouchableOpacity, ScrollView, Animated } from 'react-native'
import { Icon } from '@/components/common/Icon'
import TimeoutExitEditModal, {
  type TimeoutExitEditModalType,
  useTimeInfo,
} from '@/components/TimeoutExitEditModal'
import { pop, navigations } from '@/navigation'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo } from '@/store/player/hook'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT, NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import commonState from '@/store/common/state'
import SettingPopup, { type SettingPopupType } from '../../components/SettingPopup'
import Text from '@/components/common/Text'
import { useStatusbarHeight, useBgPic } from '@/store/common/hook'
import useWindowSize from '@/utils/hooks/useWindowSize'
import Btn from './Btn'
import TimeoutExitBtn from './TimeoutExitBtn'
import Marquee from './Marquee'
import StatusBar from '@/components/common/StatusBar'
import { handleShowArtistDetail } from '@/components/OnlineList/listAction'
import { useSettingValue } from '@/store/setting/hook'
import useCoverLuminance from '@/utils/hooks/useCoverLuminance'
import PlaybackSourceQuality from '../../components/PlaybackSourceQuality'
// 转场元素容器：RNN 会把带这个 nativeID 的 view 摘到窗口级 overlay 做入场动画，
// 期间按下其内部按钮会让 RN 测量到「不在任何 ReactRootView 内」的视图而崩进程。
import TransitionGuardView from '../../components/TransitionGuardView'
const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)
const ICON_SIZE = 22
const DOT_ACTIVE_WIDTH = scaleSizeW(18)
const DOT_INACTIVE_WIDTH = scaleSizeW(8)
const DOT_HEIGHT = scaleSizeW(8)
const DOT_BORDER_RADIUS = DOT_HEIGHT / 2

const AnimatedIndicatorDot = ({ isActive, color }: { isActive: boolean; color: string }) => {
  const animatedWidth = useRef(
    new Animated.Value(isActive ? DOT_ACTIVE_WIDTH : DOT_INACTIVE_WIDTH)
  ).current
  const animatedOpacity = useRef(new Animated.Value(isActive ? 1 : 0.7)).current

  useEffect(() => {
    Animated.parallel([
      Animated.spring(animatedWidth, {
        toValue: isActive ? DOT_ACTIVE_WIDTH : DOT_INACTIVE_WIDTH,
        useNativeDriver: false,
        tension: 50,
        friction: 7,
      }),
      Animated.spring(animatedOpacity, {
        toValue: isActive ? 1 : 0.7,
        useNativeDriver: false,
        tension: 50,
        friction: 7,
      }),
    ]).start()
  }, [isActive])

  return (
    <Animated.View
      style={{
        width: animatedWidth,
        height: DOT_HEIGHT,
        borderRadius: DOT_BORDER_RADIUS,
        backgroundColor: color,
        opacity: animatedOpacity,
      }}
    />
  )
}

const HeaderNew = memo(
  ({ pageIndex, pageCount = 2 }: { pageIndex?: number; pageCount?: 2 | 3 }) => {
    const popupRef = useRef<SettingPopupType>(null)
    const timerModalRef = useRef<TimeoutExitEditModalType>(null)
    const statusBarHeight = useStatusbarHeight()
    const theme = useTheme()
    const timeInfo = useTimeInfo()
    const { width: winWidth } = useWindowSize()
    const playMusicInfo = usePlayMusicInfo()
    const musicInfo = playMusicInfo.musicInfo
    const back = () => {
      const compId = commonState.componentIds[commonState.componentIds.length - 1]?.id
      if (compId) void pop(compId)
    }
    const showSetting = () => {
      popupRef.current?.show()
    }
    const showTimer = () => {
      timerModalRef.current?.show()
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

    return (
      <TransitionGuardView
        style={{ height: HEADER_HEIGHT + statusBarHeight, paddingTop: statusBarHeight }}
        nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}
      >
        <StatusBar />
        <View style={[styles.containerNew, { paddingHorizontal: containerPadding }]}>
          <View style={[styles.leftArea, { width: sideAreaWidth }]}>
            <Icon name="chevron-left" color={iconColor} size={24} onPress={back} />
          </View>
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
            <Icon
              name="music_time"
              color={timeInfo.active ? theme['c-primary-font-active'] : iconColor}
              size={ICON_SIZE}
              onPress={showTimer}
            />
            <Icon name="slider" color={iconColor} size={ICON_SIZE} onPress={showSetting} />
          </View>
        </View>
        <SettingPopup ref={popupRef} direction="vertical" />
        <TimeoutExitEditModal ref={timerModalRef} timeInfo={timeInfo} />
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
