import {
  PixelRatio,
  requireNativeComponent,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import type { Ref } from 'react'
import React from 'react'

// Native component registered by com.lxwalnut.music.mobile.glass.GlassPackage.
// Old-arch: ViewManager's @ReactProp setters take the nativeOnly props 1:1.
type NativeLiquidGlassProps = {
  sourceNativeId?: string
  cornerRadius?: number
  refractionHeight?: number
  refractionOffset?: number
  blurRadius?: number
  dispersion?: number
  tintAlpha?: number
  tintColorRed?: number
  tintColorGreen?: number
  tintColorBlue?: number
  touchEffectEnabled?: boolean
  style?: StyleProp<ViewStyle>
}

const NativeLiquidGlass = requireNativeComponent<NativeLiquidGlassProps>('LiquidGlassView', {
  nativeOnly: {
    sourceNativeId: true,
    cornerRadius: true,
    refractionHeight: true,
    refractionOffset: true,
    blurRadius: true,
    dispersion: true,
    tintAlpha: true,
    tintColorRed: true,
    tintColorGreen: true,
    tintColorBlue: true,
    touchEffectEnabled: true,
  },
})

// Parse '#RRGGBB', '#AARRGGBB', 'rgb(r,g,b)' / 'rgba(r,g,b,a)' into 0..1 channels.
function parseColor(c?: string): { r: number; g: number; b: number } {
  if (!c) return { r: 1, g: 1, b: 1 }
  let s = c.trim().toLowerCase()
  if (s.startsWith('#')) {
    let hex = s.slice(1)
    if (hex.length === 3) hex = hex.split('').map((ch) => ch + ch).join('')
    if (hex.length === 4) {
      // #ARGB
      hex = hex.split('').map((ch) => ch + ch).join('')
    }
    const n = parseInt(hex, 16)
    if (!Number.isNaN(n) && hex.length === 8) {
      return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }
    }
    if (!Number.isNaN(n) && hex.length === 6) {
      return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }
    }
  }
  const m = s.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/)
  if (m) {
    return { r: (+m[1]) / 255, g: (+m[2]) / 255, b: (+m[3]) / 255 }
  }
  return { r: 1, g: 1, b: 1 }
}

export interface LiquidGlassProps {
  style?: StyleProp<ViewStyle>
  /** corner radius in dp (converted to px; matches QmDeve dp2px) */
  cornerRadiusDp?: number
  /** refraction band height in dp */
  refractionHeightDp?: number
  /** refraction offset in dp */
  refractionOffsetDp?: number
  /** blur level 0..50 (raw value, not dp) */
  blurRadius?: number
  /** chromatic dispersion 0..1 */
  dispersion?: number
  /** tint opacity 0..1 */
  tintAlpha?: number
  /** tint color, e.g. '#0A84FF' or 'rgba(10,132,255,1)' */
  tintColor?: string
  /**
   * React native tag (string) of the backdrop view to sample.
   * Empty string → sample the whole screen (enclosing ReactRootView), which is
   * how the production build refracts the content behind the bar.
   */
  sourceNativeId?: string
  touchEffectEnabled?: boolean
  ref?: Ref<any>
}

/**
 * Liquid glass backdrop. Wrap it with `position:absolute; inset:0` inside your
 * container so it sits *behind* your (crisp) content and refracts what's behind
 * the whole screen. Below Android 13 (API 33) the native engine no-ops and the
 * view renders nothing, so callers should keep a fallback background for older
 * devices.
 */
export const LiquidGlass = React.forwardRef<any, LiquidGlassProps>(function LiquidGlass(
  {
    style,
    cornerRadiusDp = 40,
    refractionHeightDp = 20,
    refractionOffsetDp = 70,
    blurRadius = 4,
    dispersion = 0.5,
    tintAlpha = 0,
    tintColor,
    sourceNativeId = '',
    touchEffectEnabled = true,
  },
  forwardedRef
) {
  const density = PixelRatio.get()
  const tint = parseColor(tintColor)
  return (
    <NativeLiquidGlass
      ref={forwardedRef as Ref<any>}
      style={style}
      sourceNativeId={sourceNativeId}
      cornerRadius={cornerRadiusDp * density}
      refractionHeight={refractionHeightDp * density}
      refractionOffset={refractionOffsetDp * density}
      blurRadius={blurRadius}
      dispersion={dispersion}
      tintAlpha={tintAlpha}
      tintColorRed={tint.r}
      tintColorGreen={tint.g}
      tintColorBlue={tint.b}
      touchEffectEnabled={touchEffectEnabled}
    />
  )
})

export default LiquidGlass
