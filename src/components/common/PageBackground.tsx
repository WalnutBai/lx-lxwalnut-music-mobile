import { memo } from 'react'
import type { ReactNode } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import type { ImageSourcePropType } from 'react-native'


interface Props {
  source?: ImageSourcePropType | null
  blur?: number
  opacity?: number
  backgroundColor: string
  children?: ReactNode
}

export default memo(({ source, blur = 0, opacity = 1, backgroundColor, children }: Props) => (
  <View style={StyleSheet.absoluteFill} pointerEvents="none">
    <View style={[StyleSheet.absoluteFill, { backgroundColor }]} />
    {source == null ? null : (
      <Image
        style={[StyleSheet.absoluteFill, { opacity }]}
        source={source}
        resizeMode="cover"
        /*
          ⚠️ 不要加 `resizeMethod="resize"`：Android 上它与 `blurRadius` 是互斥的两种
          bitmap 后处理，同时给会走 resize 而**丢掉模糊**（这也是「拖了滑杆没反应」的一个原因）。
          MusicFree 的 `pageBackground.tsx` 同样没有传 resizeMethod。
        */
        fadeDuration={0}
        blurRadius={blur}
      />
    )}
    {children}
  </View>
))
