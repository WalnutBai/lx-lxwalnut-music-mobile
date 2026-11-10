import { ImageBackground, View, StyleSheet, Animated } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import themeState from '@/store/theme/state'
import { useWindowSize } from '@/utils/hooks'
import { useMemo } from 'react'
import PageBackground from '@/components/common/PageBackground'

import { defaultHeaders } from './common/Image'
import SizeView from './SizeView'
import { useBgPic } from '@/store/common/hook'

import { useSettingValue } from '@/store/setting/hook'

import { DARK_MASK_COLOR } from '@/theme'
import MusicFreeBackground from '@/screens/PlayDetail/components/MusicFreeBackground'
import { immersiveLayerOpacity } from '@/screens/PlayDetail/immersiveCoverFade'

interface Props {
  children: React.ReactNode
  allowDynamicBackground?: boolean
  forceDynamicBg?: boolean
  /** 是否绘制「沉浸封面」层（顶部清晰封面带）：只有播放详情样式 3 需要 */
  immersiveCover?: boolean
  disableBackground?: boolean
  contentBackgroundColor?: string
  glassSourceNativeId?: string
  plainBlurBackground?: boolean
  simplifyBackground?: boolean
}

export default ({
  children,
  allowDynamicBackground = false,
  forceDynamicBg = false,
  disableBackground = false,
  contentBackgroundColor,
  glassSourceNativeId,
  plainBlurBackground = false,
  simplifyBackground = false,
  immersiveCover = false,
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

  const picOpacity = themePicOpacity
  const blur = themeBlur

  const BLUR_RADIUS = blur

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

    
    const bgLayer =
      forceDynamicBg && !plainBlurBackground && typeof pic === 'string' ? (
        <>
          {}
          <MusicFreeBackground pic={pic} immersiveCoverEnabled showImmersiveCover={false} />
          {}
          {/* 沉浸封面（顶部清晰封面带）只有「样式 3」才画；样式 2 不该出现这一层 */}
          {immersiveCover ? (
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: immersiveLayerOpacity }]}>
            <MusicFreeBackground
              pic={pic}
              immersiveCoverEnabled
              showImmersiveCover
              renderBase={false}
            />
          </Animated.View>
          ) : null}
        </>
      ) : disableBackground ? null : (
        <View
          style={{
            /*
              ⚠️ 2026-11-08 「2460×1080 分辨率下最左边有一条白色竖线」。
              背景层用 `absoluteFill` 时，它和父容器是**同一个整数尺寸**；
              这类超宽屏在某些导航栏/圆角处理下会把最外侧 1px 舍入掉，
              露出 Activity 的底色（白），于是看到一条 1px 线。
              把背景层向外多铺 2px，盖住这条缝。
            */
            position: 'absolute',
            left: -2,
            top: -2,
            right: -2,
            bottom: -2,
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
    forceDynamicBg,
    windowSize.height,
    windowSize.width,
    BLUR_RADIUS,
    picOpacity,
    disableBackground,
    plainBlurBackground,
    immersiveCover,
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
