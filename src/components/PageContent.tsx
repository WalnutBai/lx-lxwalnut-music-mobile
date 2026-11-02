import { Dimensions, View, StyleSheet, Animated } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import PageBackground from '@/components/common/PageBackground'
import { useWindowSize } from '@/utils/hooks'
import { useMemo } from 'react'

import { defaultHeaders } from './common/Image'
import SizeView from './SizeView'
import { useBgPic } from '@/store/common/hook'
import { useThemeGradientBg } from '@/utils/hooks/useThemeGradientBg'

import { useBgTune, useSettingValue } from '@/store/setting/hook'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import MusicFreeBackground from '@/screens/PlayDetail/components/MusicFreeBackground'
import { immersiveLayerOpacity } from '@/screens/PlayDetail/immersiveCoverFade'
import { usePlayDetailProfileValue } from '@/screens/PlayDetail/usePlayDetailProfileValue'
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

  /*
    ⚠️ 2026-11-02 修：这里以前读的是 `theme['bg-opacity']` / `theme['bg-blur']`（**主题 extInfo**
    里那套值，来自 `theme/themes/index.ts` 的 `toNum(theme.config.extInfo['bg-blur'], 20)`）。

    而设置页「全局背景模糊」「背景不透明度」两根滑杆写的是 **app 设置** 的
    `theme.blur` / `theme.picOpacity`（见 `settings/Theme/Blur.tsx` / `PicOpacity.tsx`）。
    两边根本不是同一个键 —— 所以那两根滑杆一直是死的（数值恰好都等于主题默认的 20/60，
    所以拖了看不出来；一旦改了默认值就露馅）。

    现在：app 设置优先，主题 extInfo 只做兜底。
  */
  /*
    ⚠️ 2026-11-03 真凶找到了：这里还在读**两个 app 设置**做优先值：

      const settingPicOpacity = useSettingValue('theme.picOpacity')
      const settingBlur = useSettingValue('theme.blur')
      const themePicOpacity = typeof settingPicOpacity === 'number'
        ? settingPicOpacity            // ← 几乎永远是 true（设置里有默认值 60 / 20）
        : theme['bg-opacity']

    而「全局背景不透明度 / 全局背景模糊」这两根滑杆**早就从设置页删掉了**，
    设备上留着的是它们当年最后存下的值（你这台是 0 模糊 / 100 透明）。
    于是主题里拖到 26 / 83 永远读不到 —— 难怪"改完完全没效果"。

    现在：**只用主题里的值**（`bg-blur` / `bg-opacity`），与侧栏 / 播放列表 / 详情页统一。
  */
  const themePicOpacity = theme['bg-opacity']
  const themeBlur = theme['bg-blur']
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const bgMaskStyle = useSettingValue('playDetail.bgMaskStyle')
  const maskStyleIsTintPreset = bgMaskStyle === 'tint' || bgMaskStyle === 'tintBlur'
  const maskStyleOverrideApplies = maskStyleOverride != null && !maskStyleIsTintPreset
  const maskStyle = maskStyleOverrideApplies ? maskStyleOverride : bgMaskStyle
  const maskStyleFade = maskStyleOverrideApplies ? maskStyleFadeProgress : undefined
  const bgTune = useBgTune()
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')

  const pdBgFollowGlobal = usePlayDetailProfileValue('playDetail.bgFollowGlobal')
  const pdBgPicOpacity = usePlayDetailProfileValue('playDetail.bgPicOpacity')
  const pdBgBlur = usePlayDetailProfileValue('playDetail.bgBlur')
  const useIndependentBg = usePlayDetailBgValues && !pdBgFollowGlobal
  const picOpacity = useIndependentBg ? pdBgPicOpacity : themePicOpacity
  const blur = useIndependentBg ? pdBgBlur : themeBlur

  const BLUR_RADIUS = blur
  const GRADIENT_BLUR_RADIUS = themeBlur
  const isTrueGaussianStyle = bgStyle === 'trueGaussianGradient'
  const pageHasBgStyleSetting = usePlayDetailBgValues && !plainBlurBackground
  const gradientEnabled =
    pageHasBgStyleSetting &&
    enableGradientBg &&
    typeof pic === 'string' &&
    (forceDynamicBg || isTrueGaussianStyle)
  const trueGaussianGradientEnabled = gradientEnabled
  const themeGradientPic = useThemeGradientBg()
  const themeGradientEnabled =
    pageHasBgStyleSetting &&
    !!themeGradientPic &&
    !disableBackground &&
    (!isTrueGaussianStyle || !pic)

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
    /*
      ⚠️ 2026-11-03 修「预设主题的壁纸异常 / 像坏了」：
      `isUserBg` 只认**字符串**（用户导入的图）。预设主题走 `BG_IMAGES` 解析成
      `require()` 资源，类型是 **number** → 这里被当成"没有壁纸" ⇒ `hasBg = false`
      ⇒ 图片被按 **opacity 1** 满血铺（主题里的透明度完全失效），
      再叠上主题模糊，画面就糊成一片、看着像坏掉。
      判据改成「有没有壁纸」而不是「壁纸是不是字符串」。
    */
    const hasThemeBg = !disableBackground && themeBg != null
    const darkMaskEnabled = theme['enable-dark-mask'] === 'true'
    const hasBg = disableBackground
      ? false
      : plainBlurBackground
        ? true
        : !!pic || (hasThemeBg && !darkMaskEnabled) || themeGradientEnabled
    const themeBgSource = isUserBg ? { uri: themeBg as string, headers: defaultHeaders } : themeBg
    const bgSource = pic ? { uri: pic, headers: defaultHeaders } : themeBgSource

    const bgLayer =
      forceDynamicBg && !plainBlurBackground && typeof pic === 'string' ? (
        <>
          <GradientBackground
            instanceId="play-detail-main"
            pic={pic}
            blur={GRADIENT_BLUR_RADIUS}
            trueGaussian
            maskStyle={maskStyle}
            maskStyleFadeProgress={maskStyleFade}
            tune={bgTune}
            forceRenderScript={forceRenderScript}
          />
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
          forceRenderScript={forceRenderScript}
        />
      ) : themeGradientEnabled && themeGradientPic ? (
        <GradientBackground
          instanceId="theme-gradient-main"
          pic={themeGradientPic}
          palettePic={typeof pic === 'string' ? pic : undefined}
          blur={GRADIENT_BLUR_RADIUS}
          trueGaussian
          maskStyle={maskStyle}
          maskStyleFadeProgress={maskStyleFade}
          tune={bgTune}
          forceRenderScript={forceRenderScript}
        />
      ) : disableBackground ? null : (
        /*
          ⚠️ 2026-11-03 对齐上游/旧实现的**两条铁律**（用户连报「预设主题显示不完整 / 糊」）：

          1. **尺寸必须钉死成窗口大小**（`width/height = windowSize`），不能用
             `StyleSheet.absoluteFill` —— 后者依赖父容器的确定高度，页面一被键盘、
             底部安全区或弹层挤压，背景就只画一部分，屏幕下半截露出窗口底色
             （用户截图里那块白色断层）。
          2. **预设主题（`theme['bg-image']`）不模糊、不透明度调暗**：
             上游是 `blurRadius={pic ? BLUR_RADIUS : undefined}`，
             只有「自定义背景图 / 动态封面」才吃模糊与透明度。
             我们之前给所有图源都套了主题模糊 → 自带壁纸的主题糊成一坨。
        */
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            /*
              高度取「窗口」与「屏幕」的较大值：`window` 不含系统导航条 / 手势条，
              而我们是 edge-to-edge 绘制 —— 只用 window 会在最下面留一条露出窗口底色
              （用户反复报的那条白色断层）。
            */
            width: Math.max(windowSize.width, Dimensions.get('screen').width),
            height: Math.max(windowSize.height, Dimensions.get('screen').height),
          }}
        >
          <PageBackground
            source={bgSource}
            /*
              ⚠️ 只有**预设主题内置图**（`require()` → number）才是"原样铺"；
              其它图源（设置里的自定义背景、用户主题自己的壁纸、动态封面）都要吃
              主题的模糊度 / 透明度 —— 之前用 `typeof pic === 'string'` 判断，
              把"用户主题存在 bg-image 里的壁纸"漏掉了，于是那张图永远最亮最清晰。
            */
            blur={typeof bgSource === 'number' ? 0 : BLUR_RADIUS}
            opacity={typeof bgSource === 'number' ? 1 : picOpacity / 100}
            backgroundColor={theme['c-content-background']}
          ></PageBackground>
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
        <View
          style={{
            flex: 1,
            flexDirection: 'column',
            backgroundColor: hasBg
              ? undefined
              : (contentBackgroundColor ?? theme['c-main-background']),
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
    bgStyle,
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
    themeGradientPic,
    themeGradientEnabled,
    disableBackground,
    plainBlurBackground,
    contentBackgroundColor,
    glassSourceNativeId,
  ])

  return (
    <>
      <SizeView />
      {contentComponent}
    </>
  )
}
