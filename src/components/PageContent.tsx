// import { useEffect, useState } from 'react'
import { View, StyleSheet, Animated } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import PageBackground from '@/components/common/PageBackground'
import { useWindowSize } from '@/utils/hooks'
import { useMemo } from 'react'
import { scaleSizeAbsHR } from '@/utils/pixelRatio'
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

// const BLUR_RADIUS = Math.max(scaleSizeAbsHR(18), 10)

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
      ?
        (dynamicBgGlobal ? dynamicPic : null) || customBgPicPath || null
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
  const settingPicOpacity = useSettingValue('theme.picOpacity')
  const settingBlur = useSettingValue('theme.blur')
  const themePicOpacity = typeof settingPicOpacity === 'number' ? settingPicOpacity : theme['bg-opacity']
  const themeBlur = typeof settingBlur === 'number' ? settingBlur : theme['bg-blur']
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

  // const BLUR_RADIUS = Math.max(scaleSizeAbsHR(blur), 10)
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
    const darkMaskEnabled = theme['enable-dark-mask'] === 'true'
    const hasBg = disableBackground
      ? false
      :
        plainBlurBackground
        ? true
        : !!pic || (isUserBg && !darkMaskEnabled) || themeGradientEnabled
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
        <>
          <PageBackground
          source={bgSource}
          blur={bgSource ? BLUR_RADIUS : 0}
          opacity={hasBg ? picOpacity / 100 : 1}
          backgroundColor={theme['c-content-background']}
        >
          </PageBackground>
        </>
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
