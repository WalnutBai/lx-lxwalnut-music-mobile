import { memo, useMemo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import LinearGradient from 'react-native-linear-gradient'
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from 'react-native-svg'

import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { clamp, hslToRgb, parseColor, rgbToHsl, toCssRgb, toCssRgba } from '@/utils/color'
import { Cover, cssHsl, normHue, type FeatureCardBaseProps } from './shared'

const derivePalette = (seed: string, primary: string, isDark: boolean) => {
  const valid = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(seed)
  const rgb = parseColor(valid ? seed : primary)
  let { h, s } = rgbToHsl(rgb)
  if (s < 0.08) {
    h = 219
    s = Math.max(s, 0.12)
  } else {
    s = clamp(s, 0.12, 0.64)
  }
  const playFg = cssHsl(h, clamp(s * 0.9, 0.2, 0.58), 0.24)
  if (isDark) {
    const scrim = cssHsl(h + 10, clamp(s * 0.85, 0.14, 0.56), 0.11)
    return {
      bgHi: cssHsl(h, clamp(s * 0.95, 0.16, 0.64), 0.32),
      bgMid: cssHsl(h + 4, clamp(s * 0.9, 0.15, 0.6), 0.22),
      bgLo: cssHsl(h + 10, clamp(s * 0.85, 0.14, 0.56), 0.12),
      glowColor: cssHsl(h + 6, clamp(s * 1.1, 0.22, 0.8), 0.6),
      glowAlpha: 0.5,
      glowAlpha2: 0.16,
      softLightColor: '#ffffff',
      softLightAlpha: 0.06,
      scrim,
      scrimTop: toCssRgba(parseColor(scrim), 0.55),
      scrimClear: toCssRgba(parseColor(scrim), 0),
      ink: '#ffffff',
      inkMuted: 'rgba(255,255,255,0.84)',
      inkFaint: 'rgba(255,255,255,0.62)',
      cardBorder: 'rgba(255,255,255,0.11)',
      pillBg: 'rgba(8,8,12,0.52)',
      pillBorder: 'rgba(255,255,255,0.2)',
      pillText: '#ffffff',
      playBg: '#ffffff',
      playFg,
    }
  }
  const scrim = cssHsl(h + 10, clamp(s * 0.85, 0.14, 0.56), 0.18)
  return {
    bgHi: cssHsl(h, clamp(s * 0.95, 0.16, 0.64), 0.42),
    bgMid: cssHsl(h + 4, clamp(s * 0.9, 0.15, 0.6), 0.31),
    bgLo: cssHsl(h + 10, clamp(s * 0.85, 0.14, 0.56), 0.19),
    glowColor: cssHsl(h + 6, clamp(s * 1.0, 0.22, 0.74), 0.66),
    glowAlpha: 0.48,
    glowAlpha2: 0.16,
    softLightColor: '#ffffff',
    softLightAlpha: 0.24,
    scrim,
    scrimTop: toCssRgba(parseColor(scrim), 0.45),
    scrimClear: toCssRgba(parseColor(scrim), 0),
    ink: '#ffffff',
    inkMuted: 'rgba(255,255,255,0.84)',
    inkFaint: 'rgba(255,255,255,0.62)',
    cardBorder: 'rgba(255,255,255,0.34)',
    pillBg: 'rgba(255,255,255,0.9)',
    pillBorder: 'rgba(255,255,255,0.7)',
    pillText: cssHsl(h, clamp(s * 0.7, 0.14, 0.52), 0.18),
    playBg: '#ffffff',
    playFg,
  }
}

const ARCS = {
  radii: [66, 88, 110, 132, 154, 176, 198, 220],
  ops: [0.1, 0.085, 0.07, 0.055, 0.045, 0.035, 0.028, 0.022],
}

const S = StyleSheet.create({
  card: { overflow: 'hidden' },
  disc: { position: 'absolute', overflow: 'hidden' },
  label: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#141218',
  },
  hole: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    borderRadius: 999,
    backgroundColor: '#0b0a0e',
    borderColor: 'rgba(255,255,255,0.42)',
  },
  top: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  eyebrowLine: { height: 1, borderRadius: 1 },
  copy: { position: 'absolute' },
  title: { fontWeight: '700' },
  song: { fontWeight: '500' },
  pill: {
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  icon: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
})

export default memo(
  ({
    width,
    height,
    label,
    background,
    primaryColor,
    isDark,
    covers,
    songName,
    singer,
    count,
    isDaily,
    heartbeat,
    stream,
    playlist,
    iconName,
    pillText,
    pillBusy,
    onPillPress,
    onCardPress,
    onPlayPress,
  }: FeatureCardBaseProps) => {
    const sx = width / 156
    const sy = height / 196
    const u = Math.min(sx, sy)
    const pal = useMemo(
      () => derivePalette(background, primaryColor, isDark),
      [background, primaryColor, isDark]
    )
    const discSize = 108 * u
    const labelSize = 58 * u
    const grooveRadii = [34, 37.8, 41.6, 45.4, 49.2, 53]
    const arcCx = width - 53 * sx
    const arcCy = 66 * sy
    const iconSize = 34 * u

    const eyebrowText = heartbeat ? '' : count > 0 ? `${count} 首` : stream ? '每日更新' : ''
    const songLabel = heartbeat ? songName || '' : songName || ''
    const singerLabel = heartbeat ? '' : singer || ''

    const grain = useMemo(() => {
      let seed = 20261222
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 4294967296
      }
      const dots: Array<{ x: number; y: number; r: number; o: number }> = []
      for (let i = 0; i < 85; i++) {
        dots.push({
          x: rnd() * width,
          y: rnd() * height,
          r: (0.3 + rnd() * 0.55) * u,
          o: 0.035 + rnd() * 0.06,
        })
      }
      return dots
    }, [width, height, u])

    return (
      <TouchableOpacity
        activeOpacity={0.86}
        onPress={onCardPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={[
          S.card,
          {
            width,
            height,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: pal.cardBorder,
            backgroundColor: pal.bgHi,
          },
        ]}
      >
        <LinearGradient
          colors={[pal.bgHi, pal.bgMid, pal.bgLo]}
          locations={[0, 0.46, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <Svg style={StyleSheet.absoluteFill} width={width} height={height} pointerEvents="none">
          <Defs>
            <RadialGradient
              id="featureVinylGlow"
              gradientUnits="userSpaceOnUse"
              cx={width * 0.66}
              cy={height * 0.34}
              r={86 * u}
            >
              <Stop offset="0" stopColor={pal.glowColor} stopOpacity={pal.glowAlpha} />
              <Stop offset="0.42" stopColor={pal.glowColor} stopOpacity={pal.glowAlpha2} />
              <Stop offset="0.74" stopColor={pal.glowColor} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient
              id="featureVinylSoft"
              gradientUnits="userSpaceOnUse"
              cx={width * 0.04}
              cy={-height * 0.06}
              r={84 * u}
            >
              <Stop offset="0" stopColor={pal.softLightColor} stopOpacity={pal.softLightAlpha} />
              <Stop offset="0.7" stopColor={pal.softLightColor} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={width} height={height} fill="url(#featureVinylGlow)" />
          <Rect width={width} height={height} fill="url(#featureVinylSoft)" />
          {ARCS.radii.map((r, i) => (
            <Circle
              key={r}
              cx={arcCx}
              cy={arcCy}
              r={r * u}
              fill="none"
              stroke={pal.ink}
              strokeWidth={Math.max(0.6, (i === 0 ? 0.9 : 0.8) * u)}
              opacity={ARCS.ops[i]}
              strokeDasharray={i === 0 ? [2 * u, 5 * u] : i === 4 ? [1 * u, 7 * u] : undefined}
            />
          ))}
          {grain.map((dot, i) => (
            <Circle key={i} cx={dot.x} cy={dot.y} r={dot.r} fill={pal.ink} opacity={dot.o} />
          ))}
        </Svg>

        <LinearGradient
          colors={[pal.scrimTop, pal.scrimClear]}
          locations={[0, 0.26]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <LinearGradient
          colors={[pal.scrimClear, pal.scrimClear, pal.scrim]}
          locations={[0, 0.53, 0.63]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        <View
          pointerEvents="none"
          style={[
            S.disc,
            {
              left: 49 * sx,
              top: 12 * sy,
              width: discSize,
              height: discSize,
              borderRadius: discSize / 2,
              zIndex: 3,
              elevation: 8,
              shadowColor: '#000',
              shadowOpacity: 0.46,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 8 },
            },
          ]}
        >
          <Svg width={discSize} height={discSize}>
            <Defs>
              <RadialGradient
                id="featureVinylDisc"
                gradientUnits="userSpaceOnUse"
                cx={discSize * 0.35}
                cy={discSize * 0.27}
                r={discSize * 0.9}
              >
                <Stop offset="0" stopColor="#38343f" />
                <Stop offset="0.33" stopColor="#1c1a22" />
                <Stop offset="0.68" stopColor="#0f0e13" />
                <Stop offset="1" stopColor="#08070b" />
              </RadialGradient>
            </Defs>
            <Circle cx={discSize / 2} cy={discSize / 2} r={discSize / 2} fill="url(#featureVinylDisc)" />
            {grooveRadii.map((r) => (
              <Circle
                key={r}
                cx={discSize / 2}
                cy={discSize / 2}
                r={r * u}
                fill="none"
                stroke="rgba(255,255,255,0.085)"
                strokeWidth={Math.max(0.5, 0.8 * u)}
              />
            ))}
          </Svg>
          <LinearGradient
            colors={[
              'rgba(255,255,255,0)',
              'rgba(255,255,255,0.12)',
              'rgba(255,255,255,0.02)',
              'rgba(255,255,255,0)',
            ]}
            locations={[0, 0.34, 0.56, 0.78]}
            start={{ x: 0.15, y: 0 }}
            end={{ x: 0.85, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View
            style={[
              S.label,
              {
                width: labelSize,
                height: labelSize,
                borderRadius: labelSize / 2,
                marginLeft: -labelSize / 2,
                marginTop: -labelSize / 2,
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.24)',
              },
            ]}
          >
            {heartbeat ? (
              <Icon name="love-filled" rawSize={30 * u} color="#FFB3C1" />
            ) : (
              <Cover
                url={covers[0]}
                w={Math.max(1, labelSize - 6 * u)}
                h={Math.max(1, labelSize - 6 * u)}
                radius={labelSize / 2}
              />
            )}
          </View>
          {!heartbeat ? (
            <View
              style={[
                S.hole,
                {
                  width: 4.5 * u,
                  height: 4.5 * u,
                  marginLeft: -2.25 * u,
                  marginTop: -2.25 * u,
                  borderWidth: Math.max(0.8, 1.2 * u),
                },
              ]}
            />
          ) : null}
        </View>

        <View
          pointerEvents="box-none"
          style={[S.top, { left: 12 * sx, right: 10 * sx, top: 10 * sy, height: 20 * sy, zIndex: 7 }]}
        >
          {eyebrowText ? (
            <View style={[S.eyebrow, { gap: 5 * sx }]}>
              <View
                style={[
                  S.eyebrowLine,
                  { width: 10 * u, backgroundColor: pal.inkFaint, opacity: 0.85 },
                ]}
              />
              <Text
                size={8.5}
                color={pal.inkFaint}
                numberOfLines={1}
                style={{
                  fontWeight: '700',
                  letterSpacing: 0.08 * 8.5 * sx,
                  textShadowColor: isDark ? 'rgba(0,0,0,0.25)' : 'transparent',
                  textShadowOffset: { width: 0, height: 1 },
                  textShadowRadius: 5 * u,
                }}
              >
                {eyebrowText}
              </Text>
            </View>
          ) : (
            <View />
          )}
          {pillText ? (
            <TouchableOpacity
              activeOpacity={0.75}
              disabled={pillBusy}
              onPress={onPillPress}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="切换推荐风格"
              style={[
                S.pill,
                {
                  height: 22 * u,
                  maxWidth: 86 * sx,
                  backgroundColor: pal.pillBg,
                  borderColor: pal.pillBorder,
                  zIndex: 10,
                },
              ]}
            >
              <Text
                size={9.5}
                color={pal.pillText}
                numberOfLines={1}
                style={{ fontWeight: '600' }}
              >
                {pillBusy ? '···' : pillText}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View
          pointerEvents="none"
          style={[S.copy, { left: 12 * sx, top: 122 * sy, width: 132 * sx, zIndex: 7 }]}
        >
          <Text
            size={16}
            color={pal.ink}
            numberOfLines={1}
            style={[S.title, { letterSpacing: 0.32 * sx }]}
          >
            {label}
          </Text>
          {songLabel || singerLabel ? (
            <View style={{ marginTop: 4 * sy, width: 92 * sx }}>
              {songLabel ? (
                <Text size={12} color={pal.ink} numberOfLines={1} style={S.song}>
                  {songLabel}
                </Text>
              ) : null}
              {singerLabel ? (
                <Text size={10} color={pal.inkMuted} numberOfLines={1} style={{ marginTop: 1 * sy }}>
                  {singerLabel}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        {isDaily && !heartbeat ? (
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={onPlayPress}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`播放${label}`}
            style={[
              S.icon,
              {
                right: 12 * sx,
                top: 146 * sy,
                width: iconSize,
                height: iconSize,
                borderRadius: iconSize / 2,
                backgroundColor: pal.playBg,
                zIndex: 8,
                elevation: 5,
                shadowColor: '#000',
                shadowOpacity: 0.3,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 4 },
              },
            ]}
          >
            <Icon
              name={iconName as any}
              rawSize={(iconName === 'chevron-right' ? 15 : 16) * u}
              color={pal.playFg}
            />
          </TouchableOpacity>
        ) : (
          <View
            pointerEvents="none"
            style={[
              S.icon,
              {
                right: 12 * sx,
                top: 146 * sy,
                width: iconSize,
                height: iconSize,
                borderRadius: iconSize / 2,
                backgroundColor: pal.playBg,
                zIndex: 8,
                elevation: 5,
                shadowColor: '#000',
                shadowOpacity: 0.3,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 4 },
              },
            ]}
          >
            <Icon
              name={iconName as any}
              rawSize={(iconName === 'chevron-right' ? 15 : 16) * u}
              color={pal.playFg}
            />
          </View>
        )}
      </TouchableOpacity>
    )
  }
)
