import { memo } from 'react'
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { requireNativeComponent } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'

export const LIQUID_GLASS_SOURCE_ID = 'lx-liquid-glass-home-source'

export const PLAY_DETAIL_GLASS_SOURCE_ID = 'lx-liquid-glass-playdetail-source'

const SHADOW_MARGIN_DP = 28

const GLASS_STYLE_PRESETS = {
  halcyon: { refH: 16, refA: 52, blur: 8, disp: 0.28 },
  soft: { refH: 12, refA: 24, blur: 6, disp: 0.12 },
  flat: { refH: 0, refA: 0, blur: 24, disp: 0 },
} as const
export type GlassStyle = keyof typeof GLASS_STYLE_PRESETS
export const GLASS_STYLE_ORDER: GlassStyle[] = ['halcyon', 'soft', 'flat']

interface LiquidGlassNativeProps {
  style?: StyleProp<ViewStyle>
  sourceNativeId?: string
  cornerRadius?: number
  refractionHeight?: number
  refractionOffset?: number
  blurRadius?: number
  dispersion?: number
  tintAlpha?: number
  tintColor?: string
  glassAlpha?: number
  highlightAlpha?: number
  highlightWidth?: number
  shadowAlpha?: number
  shadowBlur?: number
  shadowOffsetY?: number
  edgeMargin?: number
}

const LiquidGlassNative =
  Platform.OS === 'android'
    ? requireNativeComponent<LiquidGlassNativeProps>('LiquidGlassView')
    : null

export const isLiquidGlassSupported = () =>
  Platform.OS === 'android' && Number(Platform.Version) >= 33

export const useLiquidGlassActive = () => {
  const debugVisible = useSettingValue('debug.showLiquidGlass') === true
  const featureEnabled = useSettingValue('player.liquidGlassEnabled') === true
  return debugVisible && featureEnabled && isLiquidGlassSupported()
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

interface Props {
  enabled: boolean
  radius: number
  shadowEnabled?: boolean
  margin?: number
  sourceNativeId?: string
  style?: StyleProp<ViewStyle>
}

export default memo(
  ({
    enabled,
    radius,
    shadowEnabled = true,
    margin = SHADOW_MARGIN_DP,
    sourceNativeId = LIQUID_GLASS_SOURCE_ID,
    style,
  }: Props) => {
    const theme = useTheme()
    const debugVisible = useSettingValue('debug.showLiquidGlass') === true
    const glassOpacity = clamp((useSettingValue('player.liquidGlassOpacity') ?? 100) / 100, 0, 1)
    const glassStyle = useSettingValue('player.liquidGlassStyle') ?? 'halcyon'
    const shadowStrength = clamp((useSettingValue('player.liquidGlassShadow') ?? 100) / 100, 0, 2)
    const glassEffect = clamp((useSettingValue('player.liquidGlassEffect') ?? 100) / 100, 0.25, 2)
    const tintOpacity = clamp(
      (useSettingValue('player.liquidGlassTintOpacity') ?? 100) / 100,
      0,
      1.5
    )

    if (!enabled || !debugVisible || LiquidGlassNative == null || !isLiquidGlassSupported()) {
      return null
    }

    const isDark = theme.isDark
    const tintAlpha = (isDark ? 0.58 : 0.46) * tintOpacity
    const highlightAlpha = isDark ? 0.1 : 0.18
    const preset = GLASS_STYLE_PRESETS[glassStyle] ?? GLASS_STYLE_PRESETS.halcyon

    const marginDp = clamp(margin, 0, SHADOW_MARGIN_DP)
    const shadowOffsetYDp = shadowEnabled ? Math.min(4 * shadowStrength, marginDp) : 0
    const shadowBlurDp = shadowEnabled
      ? Math.min(24 * shadowStrength, Math.max(0, marginDp - shadowOffsetYDp))
      : 0
    const shadowAlphaValue = shadowBlurDp > 0.5 ? (isDark ? 0.26 : 0.12) * shadowStrength : 0

    return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.surface, style]}>
        <LiquidGlassNative
          style={[
            StyleSheet.absoluteFill,
            {
              left: -marginDp,
              top: -marginDp,
              right: -marginDp,
              bottom: -marginDp,
            },
          ]}
          sourceNativeId={sourceNativeId}
          cornerRadius={radius}
          refractionHeight={preset.refH * glassEffect}
          refractionOffset={preset.refA * glassEffect}
          blurRadius={preset.blur * glassEffect}
          dispersion={preset.disp * glassEffect}
          tintColor={isDark ? '#111114' : '#ffffff'}
          tintAlpha={tintAlpha}
          glassAlpha={glassOpacity}
          highlightAlpha={highlightAlpha}
          highlightWidth={0.5}
          shadowAlpha={shadowAlphaValue}
          shadowBlur={shadowBlurDp}
          shadowOffsetY={shadowOffsetYDp}
          edgeMargin={marginDp}
        />
      </View>
    )
  }
)

const styles = StyleSheet.create({
  surface: {
    overflow: 'visible',
  },
})
