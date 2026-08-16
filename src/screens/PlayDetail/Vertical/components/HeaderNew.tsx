import { memo, useRef, useCallback, useMemo, useEffect } from 'react'
import { View, StyleSheet, TouchableOpacity, ScrollView, Animated } from 'react-native'
import { Icon } from '@/components/common/Icon'
import TimeoutExitEditModal, {
  type TimeoutExitEditModalType,
  useTimeInfo,
} from '@/components/TimeoutExitEditModal'
import { pop, navigations } from '@/navigation'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo, usePlayQuality, useStatusText } from '@/store/player/hook'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT, NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import commonState from '@/store/common/state'
import SettingPopup, { type SettingPopupType } from '../../components/SettingPopup'
import QualitySelectPopup, { type QualitySelectPopupType } from '../../components/QualitySelectPopup'
import Badge, { type BadgeType } from '@/components/common/Badge'
import Text from '@/components/common/Text'
import { useStatusbarHeight } from '@/store/common/hook'
import useWindowSize from '@/utils/hooks/useWindowSize'
import Btn from './Btn'
import TimeoutExitBtn from './TimeoutExitBtn'
import Marquee from './Marquee'
import StatusBar from '@/components/common/StatusBar'
import { handleShowArtistDetail } from '@/components/OnlineList/listAction'
import { useSettingValue } from '@/store/setting/hook'
import { isWebDAVMusicInfo } from '@/utils/webdav'
const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)
const ICON_SIZE = 22
const DOT_ACTIVE_WIDTH = scaleSizeW(18)
const DOT_INACTIVE_WIDTH = scaleSizeW(8)
const DOT_HEIGHT = scaleSizeW(8)
const DOT_BORDER_RADIUS = DOT_HEIGHT / 2

const AnimatedIndicatorDot = ({ isActive }: { isActive: boolean }) => {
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
        backgroundColor: '#000',
        opacity: animatedOpacity,
      }}
    />
  )
}

const QUALITY_BADGES: Record<LX.Quality, { text: string; type: BadgeType }> = {
  master: { text: 'Master', type: 'master' },
  atmos_plus: { text: 'Atmos+', type: 'atmos_plus' },
  atmos: { text: 'Atmos', type: 'atmos' },
  hires: { text: 'Hi-Res', type: 'hires' },
  flac: { text: 'SQ', type: 'sq' },
  '320k': { text: 'HQ', type: 'hq' },
  '192k': { text: '192K', type: 'grey' },
  '128k': { text: '128K', type: 'grey' },
}

const SOURCE_LABELS: Record<string, string> = {
  wy: 'WY',
  tx: 'TX',
  kw: 'KW',
  kg: 'KG',
  mg: 'MG',
  bilibili: 'B站',
  webdav: 'WebDAV',
}

const SOURCE_COLORS: Record<string, string> = {
  wy: '#e74c3c',
  tx: '#fece00',
  kw: '#2ecc71',
  kg: '#25d1da',
  mg: '#9b59b6',
  bilibili: '#00a1d6',
  webdav: '#3498db',
}

const HeaderNew = memo(({ pageIndex }: { pageIndex?: number }) => {
  const popupRef = useRef<SettingPopupType>(null)
  const timerModalRef = useRef<TimeoutExitEditModalType>(null)
  const qualityPopupRef = useRef<QualitySelectPopupType>(null)
  const statusBarHeight = useStatusbarHeight()
  const theme = useTheme()
  const timeInfo = useTimeInfo()
  const { width: winWidth } = useWindowSize()
  const playQuality = usePlayQuality()
  const playMusicInfo = usePlayMusicInfo()
  const musicInfo = playMusicInfo.musicInfo
  const isShowSource = useSettingValue('playDetail.isShowSource')
  const isShowQuality = useSettingValue('playDetail.isShowQuality')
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
  const showQuality = () => {
    qualityPopupRef.current?.show()
  }
  const iconColor = theme.isDark ? theme['c-font'] : theme['c-primary']
  const activeIndex = pageIndex ?? 0

  const sideAreaWidth = winWidth * 0.2
  const iconGap = scaleSizeW(12)
  const dotGap = scaleSizeW(8)
  const containerPadding = scaleSizeW(10)

  const statusText = useStatusText() ?? ''
  const isLoading =
    statusText.includes('尝试切换') ||
    statusText.includes('歌曲链接获取中') ||
    statusText.includes('获取中')

  const isWebDAV = isWebDAVMusicInfo(musicInfo)
  const isLocal = musicInfo?.source === 'local'
  const localQuality = isLocal
    ? (musicInfo.meta as LX.Music.MusicInfoMeta_local)?.quality
    : undefined
  // 本地歌曲：播放流程无真实音质可切换，展示本地检测到的真实音质档位；
  // 未检测到（旧缓存/读失败）时显示灰色「未知」占位，保证本地音质徽章始终可见
  const localQualityBadge = localQuality
    ? QUALITY_BADGES[localQuality] || { text: 'Ciallo', type: 'sq' as BadgeType }
    : { text: '未知', type: 'grey' as BadgeType }
  const qualityBadge = isLoading
    ? { text: 'Ciallo', type: 'sq' }
    : isLocal
      ? localQualityBadge
      : QUALITY_BADGES[playQuality] || { text: 'Ciallo', type: 'sq' }
  const hasQuality = !isWebDAV && (isLocal ? true : true)

  const sourceKey = isWebDAV ? 'webdav' : playMusicInfo.actualSource || musicInfo?.source || ''
  const sourceLabel = SOURCE_LABELS[sourceKey] || sourceKey.toUpperCase()
  const sourceColor = SOURCE_COLORS[sourceKey] || '#888888'
  const hasSource = !!sourceKey

  return (
    <View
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
            <AnimatedIndicatorDot isActive={activeIndex === 0} />
            <AnimatedIndicatorDot isActive={activeIndex === 1} />
          </View>
        </View>
        <View style={[styles.rightArea, { width: sideAreaWidth, gap: iconGap }]}>
          {hasSource && isShowSource && (
            <Text style={[styles.sourceLabel, { color: sourceColor }]}>{sourceLabel}</Text>
          )}
          {hasQuality && isShowQuality && (
            <TouchableOpacity onPress={isLocal ? undefined : showQuality}>
              <Badge type={qualityBadge.type} size={12} bold>
                {qualityBadge.text}
              </Badge>
            </TouchableOpacity>
          )}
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
      <QualitySelectPopup ref={qualityPopupRef} />
      <TimeoutExitEditModal ref={timerModalRef} timeInfo={timeInfo} />
    </View>
  )
})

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
