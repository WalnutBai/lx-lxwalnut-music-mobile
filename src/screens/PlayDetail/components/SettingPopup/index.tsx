import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Animated,
  Dimensions,
  ImageBackground,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import type { ReactNode } from 'react'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { Icon } from '@/components/common/Icon'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useBgPic } from '@/store/common/hook'
import { defaultHeaders } from '@/components/common/Image'
import { getPageScaleSoft, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'

import SettingLyricProgress from './settings/SettingLyricProgress'
import SettingLrcFontSize from './settings/SettingLrcFontSize'
import SettingLrcAlign from './settings/SettingLrcAlign'
import SettingMiniLyricAlign from './settings/SettingMiniLyricAlign'
import SettingCoverSpin from './settings/SettingCoverSpin'
import SettingCoverSize from './settings/SettingCoverSize'
import SettingCoverRadius from './settings/SettingCoverRadius'
import SettingMiniLyricFontSize from './settings/SettingMiniLyricFontSize'
import SettingShowPlayerOnLyric from './settings/SettingShowPlayerOnLyric'

import { adjustColorOpacity } from './cardColor'
import SongInfoCard from './components/SongInfoCard'
import { bindSubPanelParent, SubPanelHostContext } from './components/SubPanel'
import QuickActions from './components/QuickActions'
import { useSidebarFollowCustomTheme } from '@/store/theme/hook'

interface SettingPopupProps {
  direction: 'vertical' | 'horizontal'
}

export interface SettingPopupType {
  show: () => void
}

type SettingGroupId = 'playback' | 'lyrics' | 'cover'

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
  // 卡片面统一走 surface（与侧栏 / 设置页 / 播放列表同一套），不再自己压 c-main-background
  const surface = useSurface()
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
      <View style={[styles.card, { backgroundColor: surface.surface }]}>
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
            <SvgIcon
              name="collapse"
              rawSize={Math.round(18 * getPageScaleSoft(windowWidth))}
              color={theme['c-font-label']}
            />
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
  })
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const t = useI18n()
  const theme = useTheme()
  const applyGlobalBackground = useSidebarFollowCustomTheme()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const popupScale = getPageScaleSoft(windowWidth)
  const styles = useMemo(() => createStyles(popupScale), [popupScale])
  // 顶栏已删除（用户 2026-11-03），不再需要状态栏内距
  /*
    2026-11-03 用户：这个「从下至上展开的大弹窗」改为**占屏幕 2/3**（不是半屏）。
    原来这里取的是整个窗口高度（等于全屏盖住），现在按 2/3 算。
    大屏 / 横屏下也不会超过内容需要的高度，滚动由内部 ScrollView 负责。
  */
  const panelHeight = Math.floor(((windowHeight || Dimensions.get('window').height) * 2) / 3)
  const dynamicPic = useBgPic()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const pic = customBgPicPath || dynamicPic
  const isLandscape = direction === 'horizontal'
  const themeBg = isLandscape
    ? theme['bg-image-landscape'] || theme['bg-image']
    : theme['bg-image'] || theme['bg-image-landscape']
  const bgSource = !applyGlobalBackground
    ? undefined
    : pic
      ? { uri: pic, headers: defaultHeaders }
      : typeof themeBg === 'string' && themeBg
        ? { uri: themeBg, headers: defaultHeaders }
        : themeBg
  /*
    ⚠️ 下面 JSX 用到的这两个量之前**没定义**（`picOpacity` / `blur`），
    只要面板显示就抛 `ReferenceError`。口径与侧栏 / 更多操作 / 播放列表一致：
    模糊度、不透明度都取主题里的 `bg-blur` / `bg-opacity`。
  */
  const picOpacity = theme['bg-opacity']
  const blur = theme['bg-blur']

  const toggleGroup = useCallback((group: SettingGroupId) => {
    setExpandedGroups((current) => ({ ...current, [group]: !current[group] }))
  }, [])

  /*
    二级面板的宿主绑定（Context）：SubPanel 收起/展开的是**自己所在的这个**
    SettingPopup 实例 —— 竖屏/横屏两棵树各有一个实例，模块级单例会被
    后挂载的覆盖，导致点「变速/音量」关掉的是另一个实例（二级弹不出来）。
  */
  const hostApi = useMemo(
    () => ({
      hide: () => panelRef.current?.setVisible(false),
      show: () => panelRef.current?.setVisible(true),
    }),
    [],
  )

  useImperativeHandle(
    ref,
    () => ({
      show() {
        panelRef.current?.setVisible(true)
      },
    }),
    []
  )

  /*
    二级面板（音量 / 均衡器 / 变速变调 / 定时关闭）打开时，本面板自动收起；
    它关闭后再把自己放回来，避免两层叠在一起（用户 2026-11-03）。
  */
  useEffect(
    () =>
      bindSubPanelParent(
        () => panelRef.current?.setVisible(false),
        () => panelRef.current?.setVisible(true)
      ),
    []
  )

  return (
    <>
      {/*
        `inline` reaches the bottom navigation bar area, unlike a Modal dialog.
        This component lives inside the page header (a fixed-height box), and
        AnimatedSlideUpPanel stretches its overlay to the whole window from the
        mount point, so the panel no longer rides along with the header.
      */}
      {/*
        keepMounted：隐藏时不卸载子树。
        快捷区的二级面板（变速/音量/定时…）都渲染在本弹窗的内容里，
        `parentHide()` 收起本弹窗时如果卸载子树，它们会被一起销毁 ——
        二级弹窗就弹不出来了（2026-11-03）。
      */}
      <AnimatedSlideUpPanel ref={panelRef} height={panelHeight} inline keepMounted>
        <SubPanelHostContext.Provider value={hostApi}>
        <View
          style={{
            ...styles.panelContent,
            // 与侧栏同款：根底 → 页面底 → 背景图（模糊度 / 透明度跟主题）
            backgroundColor: theme['c-root-background'],
          }}
        >
          {/* 统一面板背景（与播放列表 / 更多操作同一份实现，不再用当前歌曲封面） */}
          <PanelSheetBackground />
          {/*
            ⚠️ 2026-11-03 用户：「弹窗加个顶栏？删掉」+「要和『更多操作』完全相同的弹窗」。
            所以这里的结构照抄 `MusicActionSheet`：
              小横条（handle）→ 头部（歌曲信息 + 关闭 ×）→ 列表内容
            原来的「顶栏 + 返回箭头 + 居中标题 + statusBarHeight 内距」整块删掉。
          */}
          <View style={styles.handle} />
          <View style={[styles.sheetHeader, { borderBottomColor: theme['c-border-background'] }]}>
            <View style={styles.sheetHeaderInfo}>
              <SongInfoCard />
            </View>
            <TouchableOpacity
              onPress={() => panelRef.current?.setVisible(false)}
              style={styles.sheetClose}
              accessibilityRole="button"
              accessibilityLabel={t('play_detail_setting_title')}
              hitSlop={8}
            >
              <Icon
                name="close"
                rawSize={Math.round(20 * popupScale)}
                color={theme['c-font-label']}
              />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.contentContainer}>
            <View style={styles.quickArea}>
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
            </View>
          </ScrollView>
        </View>
        </SubPanelHostContext.Provider>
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
      // 与「更多操作」一致：顶部圆角 14（= 上游 rpx(28)）
      borderTopLeftRadius: 14,
      borderTopRightRadius: 14,
    },
    /** 小横条：与 `MusicActionSheet` 同款（38×4、10/8 边距、圆角 2） */
    handle: {
      alignSelf: 'center',
      width: 38,
      height: 4,
      borderRadius: 2,
      marginTop: 10,
      marginBottom: 8,
      backgroundColor: '#a8a8a8',
    },
    /** 头部：歌曲信息 + 关闭按钮，尺寸与 `MusicActionSheet` 的 header 一致 */
    sheetHeader: {
      minHeight: 84,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 18,
      paddingBottom: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    sheetHeaderInfo: {
      flex: 1,
      minWidth: 0,
    },
    sheetClose: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: 8,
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
