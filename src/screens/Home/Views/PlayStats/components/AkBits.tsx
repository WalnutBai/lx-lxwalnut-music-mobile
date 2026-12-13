import { memo, type ReactNode } from 'react'
import { Platform, StyleSheet } from 'react-native'

import Text from '@/components/common/Text'

export const HAIR = StyleSheet.hairlineWidth

export const AK_UI_MONO = Platform.select({
  android: 'monospace',
  ios: 'Menlo',
  default: 'monospace',
}) as string

interface LatinProps {
  size?: number
  weight?: '400' | '600' | '700' | '800' | '900'
  color?: string
  style?: object
  children?: ReactNode
}

export const Latin = memo(({ size = 9, weight = '700', color, style, children }: LatinProps) => (
  <Text
    size={size}
    color={color}
    numberOfLines={1}
    style={[{ fontFamily: AK_UI_MONO, fontWeight: weight, letterSpacing: size * 0.08 }, style]}
  >
    {children}
  </Text>
))

export const Mono = Latin

export const Dot = memo(({ color, size = 3 }: { color?: string; size?: number }) => (
  <Text size={size * 2} color={color}>
    {'·'}
  </Text>
))
