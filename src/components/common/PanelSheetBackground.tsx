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
