// import { useEffect, useState } from 'react'
import { View, Dimensions } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import ImageBackground from '@/components/common/ImageBackground'
import { useWindowSize } from '@/utils/hooks'
import { useMemo } from 'react'
import { scaleSizeAbsHR } from '@/utils/pixelRatio'
import { defaultHeaders } from './common/Image'
import SizeView from './SizeView'
import { useBgPic } from '@/store/common/hook'

import { useSettingValue } from '@/store/setting/hook'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
interface Props {
  children: React.ReactNode
  allowDynamicBackground?: boolean
  /** 允许使用封面渐变背景（落雪风格，仅播放详情页传入；仍受 playDetail.bgStyle 设置控制） */
  enableGradientBg?: boolean
}

// const BLUR_RADIUS = Math.max(scaleSizeAbsHR(18), 10)

export default ({ children, allowDynamicBackground = false, enableGradientBg = false }: Props) => {
  const theme = useTheme()
  const windowSize = useWindowSize()
  const dynamicPic = useBgPic()
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const pic = customBgPicPath || (allowDynamicBackground || dynamicBgGlobal ? dynamicPic : null)
  const picOpacity = useSettingValue('theme.picOpacity')
  const blur = useSettingValue('theme.blur')
  const bgStyle = useSettingValue('playDetail.bgStyle')
  // const BLUR_RADIUS = Math.max(scaleSizeAbsHR(blur), 10)
  const BLUR_RADIUS = blur
  // gradient 保留原有封面渐变；trueGaussianGradient 使用 LE 式 RenderNode/RenderEffect 背景和深浅渐变。
  const gradientEnabled =
    enableGradientBg &&
    (bgStyle === 'gradient' || bgStyle === 'trueGaussianGradient') &&
    typeof pic === 'string'
  const trueGaussianGradientEnabled = enableGradientBg && bgStyle === 'trueGaussianGradient' && typeof pic === 'string'

  const contentComponent = useMemo(() => {
    // Use screen dimensions for background to cover cutout/notch area in edge-to-edge mode
    const screenSize = Dimensions.get('screen')
    const windowDims = Dimensions.get('window')
    const bgWidth = Math.max(screenSize.width, windowSize.width)
    const bgHeight = Math.max(screenSize.height, windowSize.height)

    // 主题背景图片处理：与 CustomBg 完全一致的加载方式
    // 根据屏幕方向选择对应背景图，缺省互备（横屏无图用竖屏，反之亦然）
    const isLandscape = windowSize.width > windowSize.height
    const portraitBg = theme['bg-image']
    const landscapeBg = theme['bg-image-landscape']
    const themeBg = isLandscape ? landscapeBg || portraitBg : portraitBg || landscapeBg
    // 内置主题自带的底纹图是 require() 资源（number），自定义主题的用户背景图是 file:// 字符串。
    // 只有「播放页动态封面」或「自定义主题背景图」才进入图片直出模式（内容层不铺主背景色）；
    // 内置主题的底纹图必须保留 c-main-background 半透明蒙版，否则暗色主题（如黑灯瞎火）会明显变亮。
    const isUserBg = typeof themeBg === 'string'
    // 暗色蒙版开关：自定义主题暗色变体可关闭蒙版让背景图直出；默认开启（字段非 'false'）
    const darkMaskEnabled = theme['enable-dark-mask'] === 'true'
    const hasBg = !!pic || (isUserBg && !darkMaskEnabled)
    // 如果是字符串 URI，包装为 { uri, headers } 格式（与 CustomBg 一致）
    const themeBgSource = isUserBg ? { uri: themeBg as string, headers: defaultHeaders } : themeBg
    const bgSource = pic ? { uri: pic, headers: defaultHeaders } : themeBgSource

    return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {gradientEnabled && pic ? (
          <GradientBackground pic={pic} blur={BLUR_RADIUS} trueGaussian={trueGaussianGradientEnabled} />
        ) : (
          <ImageBackground
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              height: bgHeight,
              width: bgWidth,
              backgroundColor: theme['c-content-background'],
            }}
            source={bgSource}
            resizeMode="cover"
            blurRadius={bgSource ? BLUR_RADIUS : undefined}
          >
            {hasBg ? (
              <View
                style={{
                  flex: 1,
                  flexDirection: 'column',
                  backgroundColor: theme['c-content-background'],
                  opacity: picOpacity / 100,
                }}
              ></View>
            ) : null}
          </ImageBackground>
        )}
        <View
          style={{
            flex: 1,
            flexDirection: 'column',
            backgroundColor: hasBg ? undefined : theme['c-main-background'],
          }}
        >
          {children}
        </View>
      </View>
    )
  }, [children, pic, theme, bgStyle, trueGaussianGradientEnabled, windowSize.height, windowSize.width, BLUR_RADIUS, picOpacity, gradientEnabled])

  return (
    <>
      <SizeView />
      {contentComponent}
    </>
  )
}
