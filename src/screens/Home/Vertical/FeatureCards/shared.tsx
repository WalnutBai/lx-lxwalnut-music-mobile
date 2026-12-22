import { memo, useEffect, useState } from 'react'
import { View } from 'react-native'

import Image from '@/components/common/Image'
import AppLogo from '@/components/common/AppLogo'
import { useTheme } from '@/store/theme/hook'
import { clamp, hslToRgb, parseColor, toCssRgb, toCssRgba } from '@/utils/color'

export type FeatureCardTheme = 'editorial' | 'aurora' | 'vinyl'

export interface FeatureCardBaseProps {
  width: number
  height: number
  label: string
  background: string
  primaryColor: string
  isDark: boolean
  covers: Array<string | undefined>
  songName?: string
  singer?: string
  count: number
  isDaily: boolean
  heartbeat?: boolean
  stream?: boolean
  playlist?: boolean
  iconName: string
  platformLabel?: string
  platformColor?: string
  dateLabel?: string
  pillText?: string
  pillBusy?: boolean
  onPillPress?: () => void
  onCardPress: () => void
  onPlayPress: () => void
}

export const normHue = (h: number) => ((h % 360) + 360) % 360
export const cssHsl = (h: number, s: number, l: number) =>
  toCssRgb(hslToRgb(normHue(h), clamp(s, 0, 1), clamp(l, 0, 1)))
export const cssHsla = (h: number, s: number, l: number, a: number) =>
  toCssRgba(hslToRgb(normHue(h), clamp(s, 0, 1), clamp(l, 0, 1)), a)
export const rgbPair = (h: number, s: number, l: number) => {
  const rgb = hslToRgb(normHue(h), clamp(s, 0, 1), clamp(l, 0, 1))
  return `${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)}`
}
export const withAlpha = (color: string, alpha: number) =>
  toCssRgba(parseColor(color), alpha)

export const Cover = memo(
  ({ url, w, h, radius }: { url?: string; w: number; h: number; radius: number }) => {
    const theme = useTheme()
    const [failed, setFailed] = useState(false)
    useEffect(() => setFailed(false), [url])
    if (!url || failed)
      return (
        <View
          style={{
            width: w,
            height: h,
            borderRadius: radius,
            backgroundColor: theme['c-primary-background'],
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <AppLogo size={Math.min(w, h) * 0.62} />
        </View>
      )
    return (
      <Image
        url={url}
        onError={() => setFailed(true)}
        style={{ width: w, height: h, borderRadius: radius }}
      />
    )
  }
)
