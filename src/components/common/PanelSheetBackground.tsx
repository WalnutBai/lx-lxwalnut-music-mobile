import { ImageBackground, StyleSheet, View } from 'react-native'

import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useWindowSize } from '@/utils/hooks'
import { defaultHeaders } from './Image'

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

  /*
    ⚠️ 2026-11-13 「播放列表 / 更多操作 在自带图片的主题下糊成一坨」。
    主题内置图（require 资源，`typeof === 'number'`）在这里被套了
    30 模糊 + 低透明度，面板又是半透明的 → 背景变成大片色块，文字难读。
    面板是**浮层**，不跟随主题壁纸：内置图直接不画（只留内容底色），
    用户导入的图 / 动态封面才照旧铺（并吃主题参数）。
  */
  const isBuiltinSource = typeof source === 'number'
  const showImage = Boolean(source) && !isBuiltinSource

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-content-background'] }]}
    >
      {showImage ? (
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
