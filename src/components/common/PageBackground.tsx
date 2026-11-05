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

        fadeDuration={0}
        blurRadius={blur}
      />
    )}
    {children}
  </View>
))
