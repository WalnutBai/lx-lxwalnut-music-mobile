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
interface Props {
  children: React.ReactNode
}

// const BLUR_RADIUS = Math.max(scaleSizeAbsHR(18), 10)

export default ({ children }: Props) => {
  const theme = useTheme();
  const windowSize = useWindowSize();
  const dynamicPic = useBgPic();
  const customBgPicPath = useSettingValue('theme.customBgPicPath');
  const pic = customBgPicPath || dynamicPic;
  const picOpacity = useSettingValue('theme.picOpacity');
  const blur = useSettingValue('theme.blur');
  // const BLUR_RADIUS = Math.max(scaleSizeAbsHR(blur), 10)
  const BLUR_RADIUS = blur

  const contentComponent = useMemo(() => {
    // Use screen dimensions for background to cover cutout/notch area in edge-to-edge mode
    const screenSize = Dimensions.get('screen');
    const windowDims = Dimensions.get('window');
    const bgWidth = Math.max(screenSize.width, windowSize.width);
    const bgHeight = Math.max(screenSize.height, windowSize.height);

    // 主题背景图片处理：与 CustomBg 完全一致的加载方式
    // 根据屏幕方向选择对应背景图，缺省互备（横屏无图用竖屏，反之亦然）
    const isLandscape = windowSize.width > windowSize.height
    const portraitBg = theme['bg-image']
    const landscapeBg = theme['bg-image-landscape']
    const themeBg = isLandscape
      ? (landscapeBg || portraitBg)
      : (portraitBg || landscapeBg)
    const hasBg = !!pic || !!themeBg
    // 如果是字符串 URI，包装为 { uri, headers } 格式（与 CustomBg 一致）
    const themeBgSource = (typeof themeBg === 'string')
      ? { uri: themeBg, headers: defaultHeaders }
      : themeBg
    const bgSource = pic ? { uri: pic, headers: defaultHeaders } : themeBgSource

    return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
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
          blurRadius={pic ? BLUR_RADIUS : undefined}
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
    );
  }, [children, pic, theme, windowSize.height, windowSize.width, BLUR_RADIUS, picOpacity]);

  return (
    <>
      <SizeView />
      {contentComponent}
    </>
  );
}
