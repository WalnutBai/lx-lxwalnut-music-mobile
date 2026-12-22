import { memo, useMemo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import LinearGradient from 'react-native-linear-gradient'
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from 'react-native-svg'

import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { clamp, hslToRgb, parseColor, rgbToHsl, toCssRgb, toCssRgba } from '@/utils/color'
import { RADIUS } from '@/theme/sectionMetrics'
import { Cover, cssHsl, cssHsla, normHue, type DailyStyleCardProps } from './shared'

const BASE_W = 369
const BASE_H = 160

const ARCS: ReadonlyArray<{
  r: number
  o: number
  w: number
  dash?: readonly [number, number]
}> = [
  { r: 99, o: 0.1, w: 0.9 },
  { r: 123, o: 0.12, w: 0.9, dash: [2, 6] },
  { r: 149, o: 0.085, w: 0.8 },
  { r: 177, o: 0.065, w: 0.8 },
  { r: 207, o: 0.08, w: 0.8, dash: [1, 8] },
  { r: 239, o: 0.05, w: 0.8 },
  { r: 273, o: 0.04, w: 0.8 },
  { r: 309, o: 0.032, w: 0.8 },
]

const derivePalette = (hex: string | undefined, dark: boolean) => {
  const base = hex ? rgbToHsl(parseColor(hex)) : { h: 220, s: 0.1, l: 0.5 }
  let h = base.h
  let s = base.s
  if (!hex || s < 0.08) {
    h = 220
    s = Math.max(s, 0.1)
  }
  if (dark) {
    const glowSat = clamp(s * 1.1, 0.22, 0.8)
    const scrimRgb = hslToRgb(normHue(h + 10), clamp(s * 0.8, 0.14, 0.52), 0.1)
    return {
      bgHi: cssHsl(h, clamp(s * 0.95, 0.16, 0.64), 0.32),
      bgMid: cssHsl(h + 4, clamp(s * 0.9, 0.15, 0.6), 0.21),
      bgLo: cssHsl(h + 10, clamp(s * 0.85, 0.14, 0.56), 0.105),
      glowColor: cssHsl(h + 6, glowSat, 0.58),
      glowAlpha: 0.58,
      glowAlpha2: 0.2,
      softLightColor: '#ffffff',
      softLightAlpha: 0.07,
      scrim: toCssRgb(scrimRgb),
      scrimClear: toCssRgba(scrimRgb, 0),
      ink: '#ffffff',
      inkMuted: 'rgba(255,255,255,0.82)',
      inkFaint: 'rgba(255,255,255,0.58)',
      inkRgb: '255,255,255',
      grainAltRgb: '0,0,0',
      cardBorder: 'rgba(255,255,255,0.12)',
      satRing: 'rgba(255,255,255,0.78)',
      playBg: '#ffffff',
      playFg: cssHsl(h, clamp(s * 0.9, 0.26, 0.58), 0.22),
      playLabel: 'rgba(255,255,255,0.86)',
    }
  }
  const inkH = normHue(h)
  const inkS = clamp(s * 0.6, 0.14, 0.46)
  const inkL = 0.135
  const inkRgbObj = hslToRgb(inkH, inkS, inkL)
  const inkRgb = `${Math.round(inkRgbObj.r)},${Math.round(inkRgbObj.g)},${Math.round(inkRgbObj.b)}`
  const scrimRgb = hslToRgb(normHue(h), clamp(s * 0.7, 0.14, 0.46), 0.94)
  return {
    bgHi: cssHsl(h, clamp(s * 0.85, 0.16, 0.58), 0.915),
    bgMid: cssHsl(h + 4, clamp(s * 0.85, 0.16, 0.58), 0.86),
    bgLo: cssHsl(h + 10, clamp(s * 0.9, 0.18, 0.6), 0.8),
    glowColor: '#ffffff',
    glowAlpha: 0.88,
    glowAlpha2: 0.34,
    softLightColor: '#ffffff',
    softLightAlpha: 0.42,
    scrim: toCssRgb(scrimRgb),
    scrimClear: toCssRgba(scrimRgb, 0),
    ink: cssHsl(inkH, inkS, inkL),
    inkMuted: cssHsla(inkH, inkS, inkL, 0.78),
    inkFaint: cssHsla(inkH, inkS, inkL, 0.56),
    inkRgb,
    grainAltRgb: '255,255,255',
    cardBorder: toCssRgba(inkRgbObj, 0.1),
    satRing: 'rgba(255,255,255,0.92)',
    playBg: cssHsl(h, clamp(s * 0.85, 0.26, 0.58), 0.17),
    playFg: '#ffffff',
    playLabel: toCssRgba(inkRgbObj, 0.82),
  }
}

const useGrainDots = (
  width: number,
  height: number,
  scale: number,
  inkRgb: string,
  altRgb: string
) =>
  useMemo(() => {
    let seed = 20261222
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    const dots: Array<{ x: number; y: number; r: number; fill: string }> = []
    for (let i = 0; i < 140; i++) {
      const x = rnd() * width
      const y = rnd() * height
      const r = (0.35 + rnd() * 0.55) * scale
      const useInk = i % 3 !== 0
      const alpha = useInk ? 0.045 + rnd() * 0.06 : 0.05 + rnd() * 0.05
      dots.push({ x, y, r, fill: `rgba(${useInk ? inkRgb : altRgb},${alpha.toFixed(3)})` })
    }
    return dots
  }, [width, height, scale, inkRgb, altRgb])

const S = StyleSheet.create({
  poster: {
    width: '100%',
    overflow: 'hidden',
    borderWidth: 1,
  },
  copy: { position: 'absolute' },
  kicker: { flexDirection: 'row', alignItems: 'center' },
  kickerLine: { height: 1, borderRadius: 1 },
  disc: {
    position: 'absolute',
    overflow: 'hidden',
    backgroundColor: '#0f0e13',
  },
  sat: {
    position: 'absolute',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#141218',
  },
  label: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#08070b',
  },
  hole: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    borderRadius: 999,
    backgroundColor: '#0b0a0e',
    borderColor: 'rgba(255,255,255,0.42)',
  },
  playWrap: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
  },
  playCircle: { alignItems: 'center', justifyContent: 'center' },
  playText: { fontWeight: '600' },
})

export default memo(
  ({
    width,
    height,
    songs,
    coverTitle,
    hintText,
    metaText,
    dateLabel: _dateLabel,
    dominantColor,
    primaryColor: _primaryColor,
    isDark,
    onOpenDetail,
    onPlay,
  }: DailyStyleCardProps) => {
    const sx = width / BASE_W
    const sy = height / BASE_H
    const unit = Math.min(sx, sy)
    const poster = useMemo(() => derivePalette(dominantColor, isDark), [dominantColor, isDark])
    const grain = useGrainDots(width, height, unit, poster.inkRgb, poster.grainAltRgb)
    const heroSong = songs[0]
    const discSize = 152 * unit
    const labelSize = 78 * unit
    const grooveRadii = [45, 49.9, 54.8, 59.7, 64.6, 69.5, 74.4]
    const satSizes = [60, 48, 44]
    const satPos = [
      { right: 123 * sx, top: 14 * sy, z: 3 },
      { right: 129 * sx, top: 80 * sy, z: 4 },
      { right: 106 * sx, top: 108 * sy, z: 5 },
    ]
    const copyWidth = Math.min(164 * sx, Math.max(120 * sx, width - 205 * sx))
    const arcCx = width - 65 * sx
    const arcCy = height / 2

    return (
      <TouchableOpacity
        activeOpacity={0.86}
        onPress={onOpenDetail}
        accessibilityRole="button"
        accessibilityLabel={`${coverTitle}，${songs.length} 首，点击查看歌单`}
        style={[
          S.poster,
          {
            height,
            borderRadius: RADIUS.rowWideCard,
            borderColor: poster.cardBorder,
          },
        ]}
      >
        <LinearGradient
          colors={[poster.bgHi, poster.bgMid, poster.bgLo]}
          locations={[0, 0.46, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <Svg style={StyleSheet.absoluteFill} width={width} height={height} pointerEvents="none">
          <Defs>
            <RadialGradient
              id="posterDiscGlow"
              gradientUnits="userSpaceOnUse"
              cx={width * 0.82}
              cy={height * 0.46}
              r={122 * sx}
            >
              <Stop offset="0" stopColor={poster.glowColor} stopOpacity={poster.glowAlpha} />
              <Stop offset="0.38" stopColor={poster.glowColor} stopOpacity={poster.glowAlpha2} />
              <Stop offset="0.72" stopColor={poster.glowColor} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient
              id="posterDiscSoft"
              gradientUnits="userSpaceOnUse"
              cx={width * 0.06}
              cy={-height * 0.08}
              r={130 * sx}
            >
              <Stop
                offset="0"
                stopColor={poster.softLightColor}
                stopOpacity={poster.softLightAlpha}
              />
              <Stop offset="0.7" stopColor={poster.softLightColor} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={width} height={height} fill="url(#posterDiscGlow)" />
          <Rect width={width} height={height} fill="url(#posterDiscSoft)" />
          {ARCS.map((arc) => (
            <Circle
              key={arc.r}
              cx={arcCx}
              cy={arcCy}
              r={arc.r * sx}
              fill="none"
              stroke={poster.ink}
              strokeWidth={arc.w * sx}
              strokeDasharray={arc.dash ? arc.dash.map((v) => v * sx) : undefined}
              opacity={arc.o}
            />
          ))}
          {grain.map((dot, index) => (
            <Circle key={index} cx={dot.x} cy={dot.y} r={dot.r} fill={dot.fill} />
          ))}
        </Svg>

        <LinearGradient
          colors={[poster.scrim, poster.scrim, poster.scrimClear]}
          locations={[0, 0.43, 0.64]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <LinearGradient
          colors={[poster.scrim, poster.scrimClear]}
          locations={[0, 0.28]}
          start={{ x: 0, y: 1 }}
          end={{ x: 0, y: 0 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {songs.slice(1, 4).map((song, index) => {
          const size = satSizes[index] * unit
          const pos = satPos[index]
          const inner = Math.max(1, size - 3)
          return (
            <View
              key={`${song.id}-${index}`}
              style={[
                S.sat,
                {
                  right: pos.right,
                  top: pos.top,
                  width: size,
                  height: size,
                  borderRadius: size / 2,
                  borderWidth: 1.5,
                  borderColor: poster.satRing,
                  zIndex: pos.z,
                },
              ]}
            >
              <Cover
                url={song.meta?.picUrl ?? undefined}
                w={inner}
                h={inner}
                radius={inner / 2}
              />
            </View>
          )
        })}

        <View
          style={[
            S.disc,
            {
              right: -11 * sx,
              top: 4 * sy,
              width: discSize,
              height: discSize,
              borderRadius: discSize / 2,
              zIndex: 6,
              elevation: 8,
              shadowColor: '#000',
              shadowOpacity: 0.45,
              shadowRadius: 18,
              shadowOffset: { width: 0, height: 12 },
            },
          ]}
        >
          <Svg width={discSize} height={discSize}>
            <Defs>
              <RadialGradient
                id="posterDiscBody"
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
            <Circle cx={discSize / 2} cy={discSize / 2} r={discSize / 2} fill="url(#posterDiscBody)" />
            {grooveRadii.map((r) => (
              <Circle
                key={r}
                cx={discSize / 2}
                cy={discSize / 2}
                r={r * unit}
                fill="none"
                stroke="rgba(255,255,255,0.085)"
                strokeWidth={Math.max(0.55, 0.9 * unit)}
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
                padding: Math.max(2, 3.5 * unit),
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.22)',
              },
            ]}
          >
            <Cover
              url={heroSong?.meta?.picUrl ?? undefined}
              w={Math.max(1, labelSize - Math.max(6, 9 * unit))}
              h={Math.max(1, labelSize - Math.max(6, 9 * unit))}
              radius={labelSize / 2}
            />
          </View>
          <View
            style={[
              S.hole,
              {
                width: 6 * unit,
                height: 6 * unit,
                marginLeft: -3 * unit,
                marginTop: -3 * unit,
                borderWidth: Math.max(1, 1.5 * unit),
              },
            ]}
          />
        </View>

        <View
          pointerEvents="none"
          style={[S.copy, { left: 16 * sx, top: 14 * sy, width: copyWidth, zIndex: 7 }]}
        >
          <View style={[S.kicker, { height: 11 * sy }]}>
            <View
              style={[
                S.kickerLine,
                {
                  width: 12 * sx,
                  backgroundColor: poster.inkFaint,
                  marginRight: 6 * sx,
                },
              ]}
            />
            <Text
              size={9}
              color={poster.inkFaint}
              style={{ fontWeight: '700', letterSpacing: 9 * 0.18 * sx }}
            >
              SIDE A
            </Text>
          </View>
          <Text
            size={21}
            color={poster.ink}
            numberOfLines={1}
            style={{
              marginTop: 5 * sy,
              fontWeight: '700',
              letterSpacing: 21 * 0.04 * sx,
            }}
          >
            {coverTitle}
          </Text>
          <Text
            size={11.5}
            color={poster.inkMuted}
            numberOfLines={1}
            style={{ marginTop: 6 * sy, fontWeight: '500' }}
          >
            {metaText}
          </Text>
          <Text
            size={10}
            color={poster.inkFaint}
            numberOfLines={1}
            style={{ marginTop: 3 * sy }}
          >
            {hintText}
          </Text>
        </View>

        <TouchableOpacity
          activeOpacity={0.72}
          onPress={onPlay}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="播放每日精选"
          style={[
            S.playWrap,
            { left: 12 * sx, bottom: 10 * sy, zIndex: 8, paddingRight: 12 * sx },
          ]}
        >
          <View
            style={[
              S.playCircle,
              {
                width: 44 * unit,
                height: 44 * unit,
                borderRadius: 22 * unit,
                marginLeft: 4 * sx,
                backgroundColor: poster.playBg,
                elevation: 6,
                shadowColor: '#000',
                shadowOpacity: 0.3,
                shadowRadius: 10,
                shadowOffset: { width: 0, height: 6 },
              },
            ]}
          >
            <Icon name="play" rawSize={18 * unit} color={poster.playFg} />
          </View>
          <Text
            size={12}
            color={poster.playLabel}
            style={[S.playText, { marginLeft: 7 * sx, letterSpacing: 0.72 * sx }]}
          >
            播放
          </Text>
        </TouchableOpacity>
      </TouchableOpacity>
    )
  }
)
