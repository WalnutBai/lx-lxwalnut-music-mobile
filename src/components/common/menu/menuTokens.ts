import { useMemo } from 'react'
import { Platform, StyleSheet } from 'react-native'

import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'

export const MENU_TOKENS = {
  hair: StyleSheet.hairlineWidth,
  mono: Platform.select({ android: 'monospace', ios: 'Menlo', default: 'monospace' }) as string,
  cellMinH: 52,
  gap: 8,
  padH: 12,
  radius: 0,
} as const

export const useMenuMetrics = () => {
  const { width } = useWindowSize()
  const scale = getPageScaleSoft(width)
  const s = (value: number) => Math.round(value * scale)
  return useMemo(() => ({ s, tokens: MENU_TOKENS, scale }), [scale])
}
