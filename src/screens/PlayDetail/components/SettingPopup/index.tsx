import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Animated, Dimensions, ImageBackground, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import type { ReactNode } from 'react'
import AnimatedSlideUpPanel, { type AnimatedSlideUpPanelType } from '@/components/common/AnimatedSlideUpPanel'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useBgTune, useSettingValue } from '@/store/setting/hook'
import { useBgPic, useStatusbarHeight } from '@/store/common/hook'
import { defaultHeaders } from '@/components/common/Image'
import { getPageScaleSoft, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'

import SettingLyricProgress from './settings/SettingLyricProgress'
import SettingLrcFontSize from './settings/SettingLrcFontSize'
import SettingLrcAlign from './settings/SettingLrcAlign'
import SettingMiniLyricAlign from './settings/SettingMiniLyricAlign'
import SettingCoverSpin from './settings/SettingCoverSpin'
import SettingShowSource from './settings/SettingShowSource'
import SettingShowQuality from './settings/SettingShowQuality'
import SettingShowAlbumName from './settings/SettingShowAlbumName'
import SettingCoverSize from './settings/SettingCoverSize'
import SettingCoverRadius from './settings/SettingCoverRadius'
import SettingMiniLyricFontSize from './settings/SettingMiniLyricFontSize'
import SettingShowPlayerOnLyric from './settings/SettingShowPlayerOnLyric'
import SettingBgStyle from './settings/SettingBgStyle'
import SettingBgTune from './settings/SettingBgTune'
import SettingBgFollowGlobal from './settings/SettingBgFollowGlobal'
import SettingBgPicOpacity from './settings/SettingBgPicOpacity'
import SettingBgBlur from './settings/SettingBgBlur'
import SettingForceRenderScript from './settings/SettingForceRenderScript'
import PanelBlurBackground from '@/components/common/PanelBlurBackground'
import { adjustColorOpacity } from './cardColor'
import SongInfoCard from './components/SongInfoCard'
import QuickActions from './components/QuickActions'
import { useThemeGradientBg } from '@/utils/hooks/useThemeGradientBg'
import { useSidebarFollowCustomTheme, useSurface } from '@/store/theme/hook'

export interface SettingPopupProps {
  direction: 'vertical' | 'horizontal'
}

export interface SettingPopupType {
  show: () => void
}

type SettingGroupId = 'playback' | 'lyrics' | 'cover' | 'info' | 'background'

const SettingGroup = ({
  title,
  expanded,
  onToggle,
  children,
}: {
  title: string
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}) => {
  const theme = useTheme()
  const sectionOpacity = 45
  const { width: windowWidth } = useWindowSize()
  const styles = useMemo(() => createStyles(getPageScaleSoft(windowWidth)), [windowWidth])
  const rotate = useRef(new Animated.Value(expanded ? 0 : 1)).current

  useEffect(() => {
    Animated.spring(rotate, {
      toValue: expanded ? 0 : 1,
      useNativeDriver: true,
      friction: 7,
      tension: 40,
    }).start()
  }, [expanded, rotate])

  const rotateInterpolate = rotate.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  })

  return (
    <View style={styles.group}>
      <View style={[styles.card, { backgroundColor: adjustColorOpacity(theme['c-main-background'], sectionOpacity) }]}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          activeOpacity={0.7}
          onPress={onToggle}
          style={styles.groupHeader}
        >
          <View style={styles.headerText}>
            <Text style={[styles.groupTitle, { color: theme['c-font'] }]}>{title}</Text>
          </View>
          <Animated.View style={{ transform: [{ rotate: rotateInterpolate }] }}>
            <SvgIcon name="collapse" rawSize={Math.round(18 * getPageScaleSoft(windowWidth))} color={theme['c-font-label']} />
          </Animated.View>
        </TouchableOpacity>
        {expanded ? <View style={styles.groupContent}>{children}</View> : null}
      </View>
    </View>
  )
}

export default forwardRef<SettingPopupType, SettingPopupProps>(({ direction }, ref) => {
  const [expandedGroups, setExpandedGroups] = useState<Record<SettingGroupId, boolean>>({
    playback: true,
    lyrics: true,
    cover: true,
    info: true,
    background: true,
  })
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const t = useI18n()
  const theme = useTheme()
  // 与侧栏卡片同一个面：给整块面板补一层压暗蒙版（与播放列表 / 更多菜单同一套）
  const surface = useSurface()
  const applyGlobalBackground = useSidebarFollowCustomTheme()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const popupScale = getPageScaleSoft(windowWidth)
  const styles = useMemo(() => createStyles(popupScale), [popupScale])
  const statusBarHeight = useStatusbarHeight()
  const panelHeight = Math.floor(windowHeight || Dimensions.get('window').height)
  const dynamicPic = useBgPic()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const pic = customBgPicPath || dynamicPic
  const picOpacity = theme['bg-opacity']
  const blur = theme['bg-blur']
  const isLandscape = direction === 'horizontal'
  const themeBg = isLandscape
    ? theme['bg-image-landscape'] || theme['bg-image']
    : theme['bg-image'] || theme['bg-image-landscape']
  const isUserBackground = applyGlobalBackground && (Boolean(pic) || theme.isCustom)
  const bgSource = !applyGlobalBackground
    ? undefined
    : pic
      ? { uri: pic, headers: defaultHeaders }
      : typeof themeBg === 'string' && themeBg
        ? { uri: themeBg, headers: defaultHeaders }
        : themeBg
  const themeGradientPic = useThemeGradientBg()
  const hasBg = Boolean(bgSource) || !!themeGradientPic
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const bgTune = useBgTune()
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')
  const showBgAdvanced = useSettingValue('debug.showBgAdvanced') as boolean
  const gradientPic = typeof pic === 'string' ? pic : undefined
  const useGradient = bgStyle === 'trueGaussianGradient' && !!gradientPic
  const useThemeGradient =
    (bgStyle !== 'trueGaussianGradient' || !gradientPic) && !!themeGradientPic
  const gradientEnabled =
    bgStyle === 'gradient' && hasBg && bgSource != null && typeof bgSource === 'object'

  const toggleGroup = useCallback((group: SettingGroupId) => {
    setExpandedGroups((current) => ({ ...current, [group]: !current[group] }))
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      show() {
        panelRef.current?.setVisible(true)
      },
    }),
    []
  )

  return (
    <>
      {/*
        `inline`：渲染在页面里（Activity 已 edge-to-edge），面板才能盖到**小白条区域**；
        Modal 是独立 Dialog，不吃 Activity 的 edge-to-edge。
      */}
      <AnimatedSlideUpPanel ref={panelRef} height={panelHeight} inline>
        <View
          style={{
            ...styles.panelContent,
            // 与上游 `panelBase` 一致：面板底只有 `colors.backdrop` 一层
            backgroundColor: theme['c-backdrop'],
          }}
        >
          <View
            style={[
              styles.popupHeader,
              { borderBottomColor: theme['c-border-background'], paddingTop: statusBarHeight },
            ]}
          >
            <TouchableOpacity
              onPress={() => panelRef.current?.setVisible(false)}
              style={styles.headerBtn}
              accessibilityRole="button"
            >
              <Icon
                name="chevron-left"
                rawSize={Math.round(20 * popupScale)}
                color={theme['c-font']}
              />
            </TouchableOpacity>
            <Text numberOfLines={1} style={styles.popupTitle}>
              {t('play_detail_setting_title')}
            </Text>
            <View style={styles.headerBtn} />
          </View>
          <ScrollView contentContainerStyle={styles.contentContainer}>
            <View style={styles.quickArea}>
              <SongInfoCard />
              <QuickActions />
            </View>
            <View onStartShouldSetResponder={() => true}>
              <SettingGroup
                title="播放控制"
                expanded={expandedGroups.playback}
                onToggle={() => toggleGroup('playback')}
              >
                <SettingLyricProgress />
              </SettingGroup>
              <SettingGroup
                title="歌词显示"
                expanded={expandedGroups.lyrics}
                onToggle={() => toggleGroup('lyrics')}
              >
                <SettingLrcFontSize direction={direction} />
                <SettingMiniLyricFontSize />
                <SettingLrcAlign />
                <SettingMiniLyricAlign />
                <SettingShowPlayerOnLyric />
              </SettingGroup>
              <SettingGroup
                title="封面显示"
                expanded={expandedGroups.cover}
                onToggle={() => toggleGroup('cover')}
              >
                <SettingCoverSize />
                <SettingCoverRadius />
                <SettingCoverSpin />
              </SettingGroup>
              <SettingGroup
                title="播放信息"
                expanded={expandedGroups.info}
                onToggle={() => toggleGroup('info')}
              >
                <View style={styles.infoRow}>
                  <SettingShowSource inline />
                  <SettingShowQuality inline />
                </View>
                <SettingShowAlbumName inline />
              </SettingGroup>
              <SettingGroup
                title="背景风格"
                expanded={expandedGroups.background}
                onToggle={() => toggleGroup('background')}
              >
                <SettingBgStyle inline />
                <View style={styles.infoRow}>
                  <SettingBgStyle id="global" inline />
                  <SettingBgFollowGlobal inline />
                </View>
                <SettingBgPicOpacity />
                <SettingBgBlur />
                {showBgAdvanced ? (
                  <>
                    <SettingForceRenderScript />
                    <SettingBgTune pic={pic} />
                  </>
                ) : null}
              </SettingGroup>
            </View>
          </ScrollView>
        </View>
      </AnimatedSlideUpPanel>
    </>
  )
})

const createStyles = (k: number) => {
  const s = (v: number) => Math.round(v * k)
  const st = (v: number) => Math.round(setSpText(v) * k)
  return StyleSheet.create({
    panelContent: {
      flex: 1,
      overflow: 'hidden',
    },
    backgroundLayer: {
      position: 'absolute',
      left: 0,
      top: 0,
      bottom: 0,
      right: 0,
    },
    popupHeader: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    headerBtn: {
      width: s(46),
      height: s(46),
      alignItems: 'center',
      justifyContent: 'center',
    },
    popupTitle: {
      flex: 1,
      textAlign: 'center',
      paddingVertical: s(13),
      fontSize: st(16),
      fontWeight: '600',
    },
    group: {
      marginHorizontal: s(12),
      marginBottom: s(12),
    },
    card: {
      borderRadius: s(12),
      overflow: 'hidden',
    },
    groupHeader: {
      minHeight: s(64),
      paddingHorizontal: s(16),
      paddingVertical: s(12),
      flexDirection: 'row',
      alignItems: 'center',
    },
    headerText: {
      flex: 1,
      paddingRight: s(10),
    },
    groupTitle: {
      fontSize: st(15),
      fontWeight: '600',
    },
    groupContent: {
      paddingHorizontal: s(16),
      paddingBottom: s(14),
    },
    infoRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    quickArea: {
      marginHorizontal: s(12),
      marginBottom: s(12),
      gap: s(10),
    },
    contentContainer: {
      paddingTop: s(8),
      paddingBottom: s(28),
    },
  })
}
