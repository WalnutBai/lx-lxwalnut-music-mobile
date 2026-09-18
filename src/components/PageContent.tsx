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
// 播放详情页「四套独立配置」的读取 hook。PageContent 本来就已经依赖 PlayDetail 子树
// （上面那行 GradientBackground），这里不算引入新的分层依赖。
import { usePlayDetailProfileValue } from '@/screens/PlayDetail/usePlayDetailProfileValue'
interface Props {
  children: React.ReactNode
  allowDynamicBackground?: boolean
  /** 允许使用封面渐变背景（落雪风格，仅播放详情页传入；仍受 playDetail.bgStyle 设置控制） */
  enableGradientBg?: boolean
  /**
   * 使用「播放详情页」独立的不透明度 / 模糊度（仅播放详情页传入）。
   * 不传时一律用主题设置里的全局值 —— 主页面等其它页面不受播放详情页的设置影响。
   */
  usePlayDetailBgValues?: boolean
  /**
   * 完全禁用背景（歌手详情页使用）：忽略自定义背景图、动态封面、主题底纹图，
   * 内容层直接铺主题主背景色。页面的视觉背景由页面内部自己绘制（如歌手页的高斯渐变头部）。
   */
  disableBackground?: boolean
}

// const BLUR_RADIUS = Math.max(scaleSizeAbsHR(18), 10)

export default ({
  children,
  allowDynamicBackground = false,
  enableGradientBg = false,
  usePlayDetailBgValues = false,
  disableBackground = false,
}: Props) => {
  const theme = useTheme()
  const windowSize = useWindowSize()
  const dynamicPic = useBgPic()
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const pic = disableBackground
    ? null
    : customBgPicPath || (allowDynamicBackground || dynamicBgGlobal ? dynamicPic : null)
  const globalPicOpacity = useSettingValue('theme.picOpacity')
  const globalBlur = useSettingValue('theme.blur')
  const bgStyle = useSettingValue('playDetail.bgStyle')
  // 「模糊渐变」档的蒙版预设（原始 / 封面主色 / 加强模糊 / 两者）。只在播放详情页的
  // 渐变分支被消费；其它页面用 ImageBackground，不受影响。
  const bgMaskStyle = useSettingValue('playDetail.bgMaskStyle')
  // 参数调试（动态模板）：全局设置，开启后接管「模糊渐变」档的整条渲染链。
  // 与 bgMaskStyle 同类（全局、不参与四套独立配置），所以用 useSettingValue。
  const bgTune = useSettingValue('playDetail.bgTune')

  // 播放详情页独立的背景调节（样式一/二 × 横竖屏 四套）。
  // 用 usePlayDetailProfileValue 而不是 useSettingValue：前者在渲染期直接读「当前方向」的
  // 档案，旋转后首帧就是新方向的值，不会先闪一帧上一个方向的不透明度/模糊度。
  const pdBgFollowGlobal = usePlayDetailProfileValue('playDetail.bgFollowGlobal')
  const pdBgPicOpacity = usePlayDetailProfileValue('playDetail.bgPicOpacity')
  const pdBgBlur = usePlayDetailProfileValue('playDetail.bgBlur')
  // 只有「播放详情页 + 用户关掉了跟随全局」才用独立值；否则（主页面 / 跟随全局）用全局值。
  const useIndependentBg = usePlayDetailBgValues && !pdBgFollowGlobal
  const picOpacity = useIndependentBg ? pdBgPicOpacity : globalPicOpacity
  const blur = useIndependentBg ? pdBgBlur : globalBlur

  // const BLUR_RADIUS = Math.max(scaleSizeAbsHR(blur), 10)
  const BLUR_RADIUS = blur
  // 模糊渐变分支独立于新增的两个滑块，始终用全局模糊值（不受「跟随全局」开关影响）
  const GRADIENT_BLUR_RADIUS = globalBlur
  // gradient 保留原有封面渐变；trueGaussianGradient 使用同一条
  // LE 式 RenderNode/RenderEffect 渲染链路，只增强真实高斯模糊，不额外压暗背景。
  const isTrueGaussianStyle = bgStyle === 'trueGaussianGradient'
  /*
    开启参数调试或「封面主色 / 参考蒙版」后，播放详情页必须真正进入 GradientBackground。
    之前这里仍只看 bgStyle：如果用户停在 global，相关设置虽然已经打开，
    PageContent 仍会走 ImageBackground，主渐变的动态颜色自然完全不会生效。
    只在播放详情页（usePlayDetailBgValues）让这些设置接管，避免影响首页等其它 PageContent。
  */
  const tuneTakesOverGradient =
    enableGradientBg &&
    usePlayDetailBgValues &&
    !!bgTune?.enabled &&
    typeof pic === 'string'
  const coverColorMaskTakesOverGradient =
    enableGradientBg &&
    usePlayDetailBgValues &&
    (bgMaskStyle === 'tint' ||
      bgMaskStyle === 'tintBlur' ||
      bgMaskStyle === 'reference' ||
      bgMaskStyle === 'referenceBlur') &&
    typeof pic === 'string'
  const gradientEnabled =
    enableGradientBg &&
    (bgStyle === 'gradient' ||
      isTrueGaussianStyle ||
      tuneTakesOverGradient ||
      coverColorMaskTakesOverGradient) &&
    typeof pic === 'string'
  const trueGaussianGradientEnabled =
    enableGradientBg &&
    (isTrueGaussianStyle || tuneTakesOverGradient || coverColorMaskTakesOverGradient) &&
    typeof pic === 'string'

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
    const themeBg = disableBackground
      ? null
      : isLandscape
        ? landscapeBg || portraitBg
        : portraitBg || landscapeBg
    // 内置主题自带的底纹图是 require() 资源（number），自定义主题的用户背景图是 file:// 字符串。
    // 只有「播放页动态封面」或「自定义主题背景图」才进入图片直出模式（内容层不铺主背景色）；
    // 内置主题的底纹图必须保留 c-main-background 半透明蒙版，否则暗色主题（如黑灯瞎火）会明显变亮。
    const isUserBg = !disableBackground && typeof themeBg === 'string'
    // 暗色蒙版开关：自定义主题暗色变体可关闭蒙版让背景图直出；默认开启（字段非 'false'）
    const darkMaskEnabled = theme['enable-dark-mask'] === 'true'
    const hasBg = disableBackground ? false : !!pic || (isUserBg && !darkMaskEnabled)
    // 如果是字符串 URI，包装为 { uri, headers } 格式（与 CustomBg 一致）
    const themeBgSource = isUserBg ? { uri: themeBg as string, headers: defaultHeaders } : themeBg
    const bgSource = pic ? { uri: pic, headers: defaultHeaders } : themeBgSource

    return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {gradientEnabled && pic ? (
          <GradientBackground
            instanceId="play-detail-main"
            pic={pic}
            blur={GRADIENT_BLUR_RADIUS}
            trueGaussian={trueGaussianGradientEnabled}
            maskStyle={bgMaskStyle}
            tune={bgTune}
          />
        ) : disableBackground ? null : (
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
  }, [children, pic, theme, bgStyle, bgMaskStyle, bgTune, trueGaussianGradientEnabled, windowSize.height, windowSize.width, BLUR_RADIUS, GRADIENT_BLUR_RADIUS, picOpacity, gradientEnabled, disableBackground])

  return (
    <>
      <SizeView />
      {contentComponent}
    </>
  )
}
