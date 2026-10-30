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
import { useBgPic } from '@/store/common/hook'
import { defaultHeaders } from '@/components/common/Image'
import { getPageScaleSoft, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'

import SettingLyricProgress from './settings/SettingLyricProgress'
import SettingPlaybackRate from './settings/SettingPlaybackRate'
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
import SettingBgMaskStyle from './settings/SettingBgMaskStyle'
import SettingBgTune from './settings/SettingBgTune'
import SettingBgFollowGlobal from './settings/SettingBgFollowGlobal'
import SettingBgPicOpacity from './settings/SettingBgPicOpacity'
import SettingBgBlur from './settings/SettingBgBlur'
import SettingForceRenderScript from './settings/SettingForceRenderScript'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import { useThemeGradientBg } from '@/utils/hooks/useThemeGradientBg'
import { useSidebarFollowCustomTheme } from '@/store/theme/hook'

export interface SettingPopupProps {
  direction: 'vertical' | 'horizontal'
}

export interface SettingPopupType {
  show: () => void
}

type SettingGroupId = 'playback' | 'lyrics' | 'cover' | 'info' | 'background'

const adjustColorOpacity = (color: string, opacity: number) => {
  const rgbaMatch = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
  if (rgbaMatch) {
    const r = parseInt(rgbaMatch[1])
    const g = parseInt(rgbaMatch[2])
    const b = parseInt(rgbaMatch[3])
    return `rgba(${r}, ${g}, ${b}, ${opacity / 100})`
  }

  const rgbMatch = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/)
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1])
    const g = parseInt(rgbMatch[2])
    const b = parseInt(rgbMatch[3])
    return `rgba(${r}, ${g}, ${b}, ${opacity / 100})`
  }

  const hexMatch = color.match(/#([0-9a-fA-F]{6})/)
  if (hexMatch) {
    const r = parseInt(hexMatch[1].slice(0, 2), 16)
    const g = parseInt(hexMatch[1].slice(2, 4), 16)
    const b = parseInt(hexMatch[1].slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${opacity / 100})`
  }

  const hexMatch3 = color.match(/#([0-9a-fA-F]{3})/)
  if (hexMatch3) {
    const r = parseInt(hexMatch3[1][0] + hexMatch3[1][0], 16)
    const g = parseInt(hexMatch3[1][1] + hexMatch3[1][1], 16)
    const b = parseInt(hexMatch3[1][2] + hexMatch3[1][2], 16)
    return `rgba(${r}, ${g}, ${b}, ${opacity / 100})`
  }

  return color
}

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
  const sectionOpacity = useSettingValue('theme.sectionOpacity')
  const { width: windowWidth } = useWindowSize()
  // 卡片骨架与主组件同一系数（阻尼页缩放），手机 k=1 逐像素不变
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
  const [isVisible, setIsVisible] = useState(false)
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
  const applyGlobalBackground = useSidebarFollowCustomTheme()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  // 弹窗骨架（卡片/标题/间距/图标）统一走阻尼页缩放（见 getPageScaleSoft）：
  // 手机（≤869dp 宽）k=1 逐像素不变；大屏整窗同乘一个系数，比例与手机一致，
  // 消除「卡片走无封顶大曲线、文字走 1.3 封顶」的比例失衡。
  const popupScale = getPageScaleSoft(windowWidth)
  const styles = useMemo(() => createStyles(popupScale), [popupScale])
  const panelHeight = Math.floor((windowHeight || Dimensions.get('window').height) * 0.72)
  const dynamicPic = useBgPic()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  // 该弹窗只从播放详情页打开，必须和 PageContent 的 allowDynamicBackground 使用同一张当前封面。
  // 之前这里受 dynamicBgGlobal 限制，主背景已切歌而弹窗仍可能没有/沿用另一套背景。
  const pic = customBgPicPath || dynamicPic
  const picOpacity = useSettingValue('theme.picOpacity')
  const blur = useSettingValue('theme.blur')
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
  /*
    「主题模糊渐变」的图源 —— 当前主题背景图。
    ⚠️ 必须在 hasBg / bgStyle 之前声明：下面两处都要读它（const 有 TDZ，顺序反了会崩）。
  */
  const themeGradientPic = useThemeGradientBg()
  const hasBg = Boolean(bgSource) || !!themeGradientPic
  const bgStyle = useSettingValue('playDetail.bgStyle')
  /*
    弹窗背景必须与**播放详情页**逐参一致（2026-10-30）：取色真值是布尔 `playDetail.bgTint`，
    页面侧的 effective maskStyle 由 `screens/PlayDetail/index.tsx` 的 `maskStyleOverride` 决定 ——
    读 `playDetail.bgMaskStyle` 会得出第三个值（播放页上它没有可观测效果，见
    `components/PageContent.tsx` 的 maskStyleIsTintPreset）。
    ⚠️ **不再传 `maskStyleFadeProgress`**：页面侧已删掉该 prop，取色开 = 整页常驻封面主色板
    （`lyricMaskFadeEnabled` 为 false ⇒ `main = tuneTintStops`）。弹窗若还传 fade，会变成
    「页面有色、弹窗灰」的新不一致 —— 两个入口同参，一行都不能单独加回去。
  */
  const bgTint = useSettingValue('playDetail.bgTint')
  const bgTune = useBgTune()
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')
  // 「高级设置」的显隐。这块开关**不在本弹窗里** —— 它是调试面板「实验功能」里的
  // `debug.showBgAdvanced`（默认关闭）。理由：这些项是「调功能」的量，日常用不到，
  // 常驻会把上面四个日常开关挤出视口；放调试面板才不会污染正常设置界面。
  // ⚠️ 与 bgTune.enabled 无关 —— 收起只是不再渲染那些输入框，不关掉正在生效的参数。
  const showBgAdvanced = useSettingValue('debug.showBgAdvanced') as boolean
  // 与 PageContent 保持同一张实际背景图：自定义背景优先，其次才是动态封面。
  // 之前这里强制使用 dynamicPic，会和播放详情页的 pic 分叉，导致设置面板显示另一首歌/另一张封面。
  const gradientPic = typeof pic === 'string' ? pic : undefined
  /*
    档位判定必须与其它「全局背景面」逐字一致 —— `MusicActionSheet`（更多操作栏）、
    `Home/Vertical/DrawerNav`（侧栏）、`player/PlayerPlaylist`（播放列表）用的都是
    `bgStyle === 'trueGaussianGradient'`：

    - 「模糊渐变」档 → GradientBackground（参数化真高斯链）；
    - 「全局模糊」档 → 下面的 ImageBackground（模糊封面 + 全局不透明度 / 模糊度）。

    ⚠️ 2026-09-19 修复：这里原本还带 `|| useTuneGradient`（`bgTune.enabled` 默认为 true，
    再加上蒙版预设 tint/tintBlur/reference/referenceBlur 也会命中），等于把「全局模糊」档
    重新顶回渐变链 —— 与 `PageContent` 同日删掉的 `tuneTakesOverGradient` 是**同一类错误**：

    参数调试 / 蒙版预设只在「模糊渐变」档**内部**生效，不能改变档位本身走哪条链。
    否则用户选「全局模糊」时，播放详情页主体是模糊界面，一打开设置面板却变成模糊渐变，
    观感直接割裂（用户报「播放详情页的设置没有跟着全局模糊走」）。
  */
  const useGradient = bgStyle === 'trueGaussianGradient' && !!gradientPic
  /*
    「主题模糊渐变」：本弹窗属于播放详情页，**与播放详情页同一条门控** ——
    停在「模糊渐变」档（`bgStyle === 'trueGaussianGradient'`）时仍用封面渐变；
    其余档位才跟随主题背景图（与 PageContent 的 themeGradientEnabled 逐字一致）。
  */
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
        setIsVisible(true)
      },
    }),
    []
  )

  useEffect(() => {
    if (isVisible) {
      requestAnimationFrame(() => {
        panelRef.current?.setVisible(true)
      })
    }
  }, [isVisible])

  const handlePanelHide = useCallback(() => {
    setIsVisible(false)
  }, [])

  return (
    <>
      <AnimatedSlideUpPanel ref={panelRef} onHide={handlePanelHide} height={panelHeight}>
        <View
          style={{
            ...styles.panelContent,
            backgroundColor: hasBg ? 'transparent' : theme['c-content-background'],
          }}
        >
          {hasBg && useGradient && gradientPic ? (
            <View style={styles.backgroundLayer}>
              <GradientBackground
                instanceId="setting-popup"
                pic={gradientPic}
                blur={blur}
                trueGaussian
                maskStyle={bgTint ? 'tint' : 'original'}
                tune={bgTune}
                forceRenderScript={forceRenderScript}
              />
            </View>
          ) : hasBg && useThemeGradient && themeGradientPic ? (
            <View style={styles.backgroundLayer}>
              <GradientBackground
                instanceId="setting-popup"
                pic={themeGradientPic}
                /* 与上面封面分支对齐：蒙版预设与界面参数照常生效，取色仍走当前歌曲封面 */
                palettePic={gradientPic}
                blur={blur}
                trueGaussian
                maskStyle={bgTint ? 'tint' : 'original'}
                tune={bgTune}
                forceRenderScript={forceRenderScript}
              />
            </View>
          ) : hasBg && bgSource ? (
            <ImageBackground
              style={styles.backgroundLayer}
              source={bgSource}
              resizeMode="cover"
              blurRadius={blur}
            >
              <View
                style={{
                  flex: 1,
                  backgroundColor: isUserBackground
                    ? theme['c-content-background']
                    : theme['c-main-background'],
                  opacity: isUserBackground ? picOpacity / 100 : 1,
                }}
              />
            </ImageBackground>
          ) : null}
          <View style={[styles.popupHeader, { borderBottomColor: theme['c-border-background'] }]}>
            <Text style={styles.popupTitle}>{t('play_detail_setting_title')}</Text>
            <TouchableOpacity
              onPress={() => panelRef.current?.setVisible(false)}
              style={styles.closeButton}
            >
              <Icon name="close" rawSize={Math.round(14 * popupScale)} color={theme['c-font-label']} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.contentContainer}>
            <View onStartShouldSetResponder={() => true}>
              <SettingGroup
                title="播放控制"
                expanded={expandedGroups.playback}
                onToggle={() => toggleGroup('playback')}
              >
                <SettingLyricProgress />
                <SettingPlaybackRate />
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
                {/* 第一行：「模糊渐变」（单档，占满一行）。
                    `inline` 是**对齐**要求：本行的勾选框必须与下一行「全局模糊」的左边缘
                    严格重合。非 inline 的 `styles.container` 自带 `paddingLeft: 15`，
                    而下一行的 inline 变体是 0，加上 `groupContent` 的 `paddingHorizontal: 16`
                    就会出现 31 vs 16 的错位（2026-09-19 用户报「模糊渐变和全局模糊没有对齐」）。 */}
                <SettingBgStyle inline />
                {/* 第二行：「全局模糊」(= 原「全局背景图」) 与「跟随全局配置」并排 */}
                <View style={styles.infoRow}>
                  <SettingBgStyle id="global" inline />
                  <SettingBgFollowGlobal inline />
                </View>
                {/* 第三、四行：两个滑块各占一行（按用户要求：不透明度在前、模糊度在后） */}
                <SettingBgPicOpacity />
                <SettingBgBlur />
                {/* 日常项到此为止 —— 以下两块都是「调功能」的量（背景蒙版：选方案；
                    参数调试：手动拧 20+ 个数值），日常用不到却占了大半高度。
                    它们的显隐由调试面板「实验功能」的 showBgAdvanced 决定（默认关），
                    条件挂载，收起时不产生任何渲染开销 */}
                {showBgAdvanced ? (
                  <>
                    {/* 只对「模糊渐变」档生效；放在参数调试之前 —— 它是「选方案」，
                        参数调试是「手动接管」，先选方案再进手动更合阅读顺序 */}
                    <SettingBgMaskStyle />
                    <SettingForceRenderScript />
                    {/* pic 必须与本弹窗的背景实例同源（`customBgPicPath || dynamicPic`）：
                        面板侧要拿封面主色来判断「主渐变输入框为什么不跟着变」，
                        自己再调一次 useBgPic() 迟早会和这里分叉 */}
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

// 弹窗骨架样式工厂：所有尺寸 = 设计值 × k（阻尼页缩放）。
// 字号用 setSpText(v)×k 与弹窗内文字组件（PopupText）同曲线，比例与手机一致。
const createStyles = (k: number) => {
  const s = (v: number) => Math.round(v * k)
  const st = (v: number) => Math.round(setSpText(v) * k)
  return StyleSheet.create({
    panelContent: {
      flex: 1,
      borderTopLeftRadius: s(8),
      borderTopRightRadius: s(8),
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
      justifyContent: 'space-between',
    },
    popupTitle: {
      paddingLeft: s(15),
      paddingVertical: s(15),
      fontSize: st(14),
    },
    closeButton: {
      padding: s(15),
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
    contentContainer: {
      paddingTop: s(8),
      paddingBottom: s(12),
    },
  })
}
