import { ImageBackground, View, StyleSheet, Animated } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import themeState from '@/store/theme/state'
import { useWindowSize } from '@/utils/hooks'
import { useMemo } from 'react'
import PageBackground from '@/components/common/PageBackground'

import { defaultHeaders } from './common/Image'
import SizeView from './SizeView'
import { useBgPic } from '@/store/common/hook'

import { useBgTune, useSettingValue } from '@/store/setting/hook'
// 暗色蒙版色值：与主题编辑器预览共用同一个常量（见 `src/theme/index.js`）
import { DARK_MASK_COLOR } from '@/theme'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import MusicFreeBackground from '@/screens/PlayDetail/components/MusicFreeBackground'
import { immersiveLayerOpacity } from '@/screens/PlayDetail/immersiveCoverFade'

interface Props {
  children: React.ReactNode
  allowDynamicBackground?: boolean
  enableGradientBg?: boolean
  forceDynamicBg?: boolean
  usePlayDetailBgValues?: boolean
  disableBackground?: boolean
  contentBackgroundColor?: string
  maskStyleOverride?: LX.AppSetting['playDetail.bgMaskStyle']
  maskStyleFadeProgress?: Animated.Value
  glassSourceNativeId?: string
  plainBlurBackground?: boolean
  /**
   * 转场退出中（对齐上游 `musicDetail/index.tsx:33` 的 `isExiting`）：
   * 只保留最便宜的背景层 —— 撤掉真高斯 + 沉浸封面（两张 MaskedView + 两张 50px 模糊图），
   * 让 pop 动画轻装跑，返回后再恢复。
   */
  simplifyBackground?: boolean
}

export default ({
  children,
  allowDynamicBackground = false,
  enableGradientBg = false,
  forceDynamicBg = false,
  usePlayDetailBgValues = false,
  disableBackground = false,
  contentBackgroundColor,
  maskStyleOverride,
  maskStyleFadeProgress,
  glassSourceNativeId,
  plainBlurBackground = false,
  simplifyBackground = false,
}: Props) => {
  const theme = useTheme()
  const windowSize = useWindowSize()
  const dynamicPic = useBgPic()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const pic = disableBackground
    ? null
    : plainBlurBackground
      ? (dynamicBgGlobal ? dynamicPic : null) || customBgPicPath || null
      : (allowDynamicBackground && forceDynamicBg ? dynamicPic : null) ||
        (dynamicBgGlobal ? dynamicPic : null) ||
        customBgPicPath ||
        (allowDynamicBackground ? dynamicPic : null)

  const themePicOpacity = theme['bg-opacity']
  const themeBlur = theme['bg-blur']
  const isAutoTheme = useSettingValue('common.isAutoTheme')
  const isDarkThemeSetting = useSettingValue('common.isDarkTheme')
  const isDarkMode = isAutoTheme ? themeState.shouldUseDarkColors : isDarkThemeSetting
  const bgMaskStyle = useSettingValue('playDetail.bgMaskStyle')
  const maskStyleIsTintPreset = bgMaskStyle === 'tint' || bgMaskStyle === 'tintBlur'
  const maskStyleOverrideApplies = maskStyleOverride != null && !maskStyleIsTintPreset
  const maskStyle = maskStyleOverrideApplies ? maskStyleOverride : bgMaskStyle
  const maskStyleFade = maskStyleOverrideApplies ? maskStyleFadeProgress : undefined
  const bgTune = useBgTune()

  const picOpacity = themePicOpacity
  const blur = themeBlur

  /*
    样式三的副背景（真高斯 GradientBackground）按需挂载。
    它平时被 MusicFree 不透明黑底整块盖住、完全看不见，但 RenderEffect 每帧都在算；
    页面推入时 RNN 把整个 content 平移，这一层会被迫跟着每帧重算 → 转场卡。
    只有用户真的翻到歌词页 / 信息页（沉浸层开始淡出）才挂，见 immersiveCoverFade.ts。
  */
  const BLUR_RADIUS = blur
  const GRADIENT_BLUR_RADIUS = themeBlur
  const pageHasBgStyleSetting = usePlayDetailBgValues && !plainBlurBackground
  const gradientEnabled =
    pageHasBgStyleSetting && enableGradientBg && typeof pic === 'string' && forceDynamicBg
  const trueGaussianGradientEnabled = gradientEnabled

  const contentComponent = useMemo(() => {
    const isLandscape = windowSize.width > windowSize.height
    const portraitBg = theme['bg-image']
    const landscapeBg = theme['bg-image-landscape']
    const themeBg = disableBackground
      ? null
      : isLandscape
        ? landscapeBg || portraitBg
        : portraitBg || landscapeBg
    const isUserBg = !disableBackground && typeof themeBg === 'string'
    const hasThemeBg = !disableBackground && themeBg != null
    const darkMaskRaw =
      (theme as unknown as Record<string, string | boolean | undefined>)['enable-dark-mask'] ??
      (
        theme as unknown as {
          darkConfig?: { extInfo?: Record<string, string | undefined> }
        }
      ).darkConfig?.extInfo?.['enable-dark-mask']
    const darkMaskEnabled = darkMaskRaw === 'true' || darkMaskRaw === true
    const hasBg = disableBackground
      ? false
      : plainBlurBackground
        ? true
        : !!pic || (hasThemeBg && !darkMaskEnabled)
    const themeBgSource = isUserBg ? { uri: themeBg as string, headers: defaultHeaders } : themeBg
    const bgSource = pic ? { uri: pic, headers: defaultHeaders } : themeBgSource
    /**
     * 当前图源是不是**预设主题内置图**（`require()` → number）。
     * 只有这一类"原样铺 + 蒙版"；其它图源一律吃主题的模糊度/透明度。
     */
    const isPresetThemeBg = typeof bgSource === 'number'
    console.log('[页面背景]', {
      图源: isPresetThemeBg
        ? '预设主题内置图(require)'
        : bgSource == null
          ? '无(null)'
          : typeof bgSource === 'string'
            ? bgSource
            : ((bgSource as { uri?: string } | undefined)?.uri ?? bgSource),
      有无图: bgSource != null,
      预设: isPresetThemeBg,
      暗色蒙版: darkMaskEnabled ? '常驻(暗色模式)' : '关(亮色模式)',
      暗色模式: isDarkMode,
      主题isDark: theme.isDark,
      透明度: picOpacity,
      模糊: BLUR_RADIUS,
      页面底色: theme['c-content-background'],
      应用底色: theme['c-app-background'] ?? '(未设置)',
      页面底压平: theme['c-page-base'],
      分支:
        forceDynamicBg && typeof pic === 'string'
          ? '播放页封面渐变'
          : gradientEnabled && pic
            ? '封面渐变'
            : disableBackground
              ? '禁用背景'
              : 'ImageBackground(图)',
    })

    /*
      播放详情页的背景 = **上游 MusicFree `musicDetail/components/background.tsx` 的原样结构**：

        黑底 + `blurRadius={50}` 的封面铺满（这一层**永远在**，就是歌词页 / 信息页的背景）
        + 沉浸封面（0.82H 模糊 + 0.62H 清晰，两张 MaskedView）—— 只在播放主页显示，
        翻到歌词 / 信息页时随 `immersiveLayerOpacity` 淡出，露出下面那层模糊封面。

      上游翻页时也只淡出沉浸部分，模糊底从不换成主题壁纸 —— 页面背景始终是"这首歌的封面"。
      所以这里画两份 `MusicFreeBackground`：
        下层 `showImmersiveCover={false}`：只有黑底 + 模糊封面，常驻；
        上层 `showImmersiveCover`：完整沉浸构图，套 `immersiveLayerOpacity` 淡出。
      上层淡到 0 后，画面 = 下层 = 上游非沉浸状态的观感。
    */
    const bgLayer =
      forceDynamicBg && !plainBlurBackground && typeof pic === 'string' ? (
        <>
          {/*
            底层：和播放主页下半部分**同一个组件、同一组参数**（黑底 + 50px 模糊封面）。
            播放主页时被上面的沉浸构图盖住；翻到歌词页 / 信息页时沉浸构图淡出，
            露出的就是它 —— 也就是说三页共用同一份「封面模糊」，与主题参数无关。
          */}
          <MusicFreeBackground pic={pic} immersiveCoverEnabled showImmersiveCover={false} />
          {/* 上层：沉浸封面（0.82H 模糊 + 0.62H 清晰），播放主页显示，翻页淡出 */}
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: immersiveLayerOpacity }]}>
            <MusicFreeBackground pic={pic} immersiveCoverEnabled showImmersiveCover />
          </Animated.View>
        </>
      ) : gradientEnabled && pic ? (
        <GradientBackground
          instanceId="play-detail-main"
          pic={pic}
          blur={GRADIENT_BLUR_RADIUS}
          trueGaussian={trueGaussianGradientEnabled}
          maskStyle={maskStyle}
          maskStyleFadeProgress={maskStyleFade}
          tune={bgTune}
        />
      ) : disableBackground ? null : (
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            height: windowSize.height,
            width: windowSize.width,
            backgroundColor: theme['c-root-background'],
          }}
        >
          {bgSource == null ? null : (
            <ImageBackground
              style={{ flex: 1 }}
              source={bgSource}
              resizeMode="cover"
              blurRadius={isPresetThemeBg ? undefined : BLUR_RADIUS}
            >
              {isPresetThemeBg ? null : (
                <View
                  style={{
                    flex: 1,
                    backgroundColor: theme['c-content-background'],
                    opacity: 1 - picOpacity / 100,
                  }}
                />
              )}
            </ImageBackground>
          )}
          {/*
            ⚠️ 2026-11-03 「开了暗色蒙版，只有预览里有，界面上没有」。
            两个原因：
              ① 它原来**只参与 `hasBg` 判断**，压根没画过这一层；
              ② 我上一版补的这层写在 `<ImageBackground>` **前面**，
                 在 RN 里后渲染的兄弟节点在上层 → 立刻被壁纸盖住，等于没有。
            位置必须在**图之后**（内容之前）：只压背景，不影响文字。
          */}
          {darkMaskEnabled ? (
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.28)' }]}
            />
          ) : null}
        </View>
      )

    return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {glassSourceNativeId == null || bgLayer == null ? (
          bgLayer
        ) : (
          <View
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
            nativeID={glassSourceNativeId}
            collapsable={false}
          >
            {bgLayer}
          </View>
        )}
        {/*
          ✅ 「蒙版层」——就是这一层（原项目 `PageContent.tsx:76-84`）：

            <View style={{ flex:1, flexDirection:'column',
                           backgroundColor: pic ? undefined : theme['c-main-background'] }}>

          语义：
            · 有 `pic`（自定义背景图 / 动态封面）→ 透明，压暗由图内那层 `opacity` 负责；
            · **没有 `pic`（预设主题自带壁纸）→ 铺 `c-main-background`**，
              这层通常是半透明的白/深色，正好把壁纸"洗淡"，字才压得住。

          ⚠️ 2026-11-03 用户：「自带壁纸的主题没有蒙版层，亮到看不清字」。
          我前面把它改成了 `hasBg ? undefined : …` —— 而预设主题因为有 `bg-image`，
          `hasBg` 恒为 true，于是**蒙版永远不画**，壁纸原样铺满、白字全糊。
          现在恢复原判据：只看 `pic`。
        */}
        <View
          style={{
            flex: 1,
            flexDirection: 'column',
            /*
              蒙版层：**只有预设主题内置图**才铺（把它"洗淡"，深色字压得住）。
              用户自己的壁纸 / 自定义图 / 动态封面走"图 × 透明度"，不再叠这层，
              否则会和透明度重复压暗（图变死黑）。
              判据与背景图那支保持一致（`isPresetThemeBg`），不再用 `pic`。
            */
            backgroundColor: isPresetThemeBg
              ? (contentBackgroundColor ?? theme['c-main-background'])
              : undefined,
          }}
        >
          {children}
        </View>
      </View>
    )
  }, [
    children,
    pic,
    theme,
    maskStyle,
    maskStyleFade,
    bgTune,
    forceDynamicBg,
    trueGaussianGradientEnabled,
    windowSize.height,
    windowSize.width,
    BLUR_RADIUS,
    GRADIENT_BLUR_RADIUS,
    picOpacity,
    gradientEnabled,
    disableBackground,
    plainBlurBackground,
    contentBackgroundColor,
    glassSourceNativeId,
    isDarkMode,
  ])

  return (
    <>
      <SizeView />
      {contentComponent}
    </>
  )
}
