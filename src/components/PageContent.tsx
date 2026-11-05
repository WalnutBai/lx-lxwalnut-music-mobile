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

    
    const bgLayer =
      forceDynamicBg && !plainBlurBackground && typeof pic === 'string' ? (
        <>
          {}
          <MusicFreeBackground pic={pic} immersiveCoverEnabled showImmersiveCover={false} />
          {}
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
        <View
          style={{
            flex: 1,
            flexDirection: 'column',
            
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
