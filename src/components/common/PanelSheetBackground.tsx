import { ImageBackground, StyleSheet, View } from 'react-native'

import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useWindowSize } from '@/utils/hooks'
import { defaultHeaders } from './Image'

/**
 * 底部上滑面板的统一背景（2026-11-03）。
 *
 * 播放列表 / 更多操作 / 播放详情设置 三处原来各写一套，结果三种样子。
 * 现在只认一个口径，和侧栏、普通页面同源：
 *   页面底（c-content-background）
 *     └ 壁纸（按方向取竖版/横版，opacity = 主题透明度，blurRadius = 主题模糊度）
 *
 * ⚠️ 刻意**不**用「当前歌曲封面」：那会让每个面板的背景跟着歌跑（用户报的第三个问题）。
 * 面板底色由调用处的容器给 `theme['c-root-background']`。
 */
export default () => {
  const theme = useTheme()
  const { width, height } = useWindowSize()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')

  const isLandscape = width > height
  const themeBg = isLandscape
    ? theme['bg-image-landscape'] || theme['bg-image']
    : theme['bg-image'] || theme['bg-image-landscape']
  const source = customBgPicPath
    ? { uri: customBgPicPath, headers: defaultHeaders }
    : typeof themeBg === 'string' && themeBg
      ? { uri: themeBg, headers: defaultHeaders }
      : themeBg

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-content-background'] }]}
    >
      {source ? (
        <ImageBackground
          style={[StyleSheet.absoluteFill, { opacity: theme['bg-opacity'] / 100 }]}
          source={source}
          resizeMode="cover"
          blurRadius={theme['bg-blur']}
        />
      ) : null}
    </View>
  )
}
