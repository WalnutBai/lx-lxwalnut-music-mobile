import { memo, useMemo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import LinearGradient from 'react-native-linear-gradient'
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg'

import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { clamp, hslToRgb, parseColor, rgbToHsl, toCssRgb, toCssRgba } from '@/utils/color'
import { RADIUS } from '@/theme/sectionMetrics'
import { Cover, cssHsl, normHue, type DailyStyleCardProps } from './shared'

const BASE_W = 369
const BASE_H = 160

const deriveAuroraPalette = (
  dominant: string | undefined,
  primary: string,
  dark: boolean
) => {
  let baseRgb = parseColor(dominant || primary || '#4F6BED')
  let { h, s, l } = rgbToHsl(baseRgb)
  if (!dominant || s < 0.12) {
    baseRgb = parseColor(primary || '#4F6BED')
    const hsl = rgbToHsl(baseRgb)
    h = hsl.h
    s = hsl.s
  }
  const playInk = cssHsl(h, clamp(s, 0.55, 0.72), 0.36)
  if (dark) {
    return {
      canvasTop: cssHsl(h, clamp(s * 0.8, 0.42, 0.6), 0.15),
      canvasBot: cssHsl(h + 14, clamp(s * 0.72, 0.38, 0.56), 0.085),
      blobA: cssHsl(h + 10, 0.82, 0.58),
      blobB: cssHsl(h - 34, 0.78, 0.6),
      blobC: cssHsl(h + 48, 0.76, 0.52),
      blobAOp: 0.9,
      blobBOp: 0.62,
      blobCOp: 0.52,
      blobA4Op: 0.45,
      ink: '#ffffff',
      sub: 'rgba(255,255,255,0.84)',
      hint: 'rgba(255,255,255,0.62)',
      spark: '#ffffff',
      glass: 'rgba(255,255,255,0.5)',
      glassSoft: 'rgba(255,255,255,0.28)',
      scrimBottom: 'rgba(5,7,18,0.78)',
      scrimMid: 'rgba(5,7,18,0.3)',
      scrimLeft: 'rgba(5,7,18,0.48)',
      cardBorder: 'rgba(255,255,255,0.11)',
      gloss: 'rgba(255,255,255,0.11)',
      arc: 'rgba(255,255,255,0.34)',
      arcOp: [0.55, 0.3, 0.16],
      playInk,
      ringColor: 'rgba(255,255,255,0.65)',
    }
  }
  const ink = hslToRgb(normHue(h), clamp(s * 0.7, 0.18, 0.46), 0.16)
  return {
    canvasTop: cssHsl(h, clamp(s * 0.5, 0.18, 0.42), 0.895),
    canvasBot: cssHsl(h + 14, clamp(s * 0.45, 0.16, 0.38), 0.835),
    blobA: cssHsl(h + 10, 0.82, 0.66),
    blobB: cssHsl(h - 34, 0.78, 0.72),
    blobC: cssHsl(h + 48, 0.76, 0.62),
    blobAOp: 0.8,
    blobBOp: 0.64,
    blobCOp: 0.6,
    blobA4Op: 0.4,
    ink: toCssRgb(ink),
    sub: toCssRgba(ink, 0.78),
    hint: toCssRgba(ink, 0.56),
    spark: playInk,
    glass: 'rgba(255,255,255,0.94)',
    glassSoft: 'rgba(255,255,255,0.66)',
    scrimBottom: 'rgba(255,255,255,0.80)',
    scrimMid: 'rgba(255,255,255,0.34)',
    scrimLeft: 'rgba(255,255,255,0.54)',
    cardBorder: 'rgba(255,255,255,0.86)',
    gloss: 'rgba(255,255,255,0.46)',
    arc: 'rgba(255,255,255,0.88)',
    arcOp: [0.7, 0.4, 0.22],
    playInk,
    ringColor: 'rgba(255,255,255,0.65)',
  }
}

const S = StyleSheet.create({
  card: {
    width: '100%',
    overflow: 'hidden',
  },
  glassCover: {
    position: 'absolute',
    overflow: 'hidden',
    backgroundColor: '#17171f',
  },
  playWrap: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playRing: { position: 'absolute', borderWidth: 1 },
  playBtn: { alignItems: 'center', justifyContent: 'center' },
})

const GlassCover = memo(
  ({
    url,
    w,
    h,
    radius,
    style,
    ringColor,
    ringWidth,
  }: {
    url?: string
    w: number
    h: number
    radius: number
    style?: object
    ringColor: string
    ringWidth: number
  }) => (
    <View style={[S.glassCover, style, { width: w, height: h, borderRadius: radius }]}>
      <Cover url={url} w={w} h={h} radius={radius} />
      <LinearGradient
        colors={['rgba(255,255,255,0.44)', 'rgba(255,255,255,0.10)', 'rgba(255,255,255,0)']}
        locations={[0, 0.22, 0.48]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: radius, borderWidth: ringWidth, borderColor: ringColor },
        ]}
      />
    </View>
  )
)

export default memo(
  ({
    width,
    height,
    songs,
    coverTitle,
    hintText,
    metaText,
    dominantColor,
    primaryColor,
    isDark,
    onOpenDetail,
    onPlay,
  }: DailyStyleCardProps) => {
    const sx = width / BASE_W
    const sy = height / BASE_H
    const unit = Math.min(sx, sy)
    const pal = useMemo(
      () => deriveAuroraPalette(dominantColor, primaryColor, isDark),
      [dominantColor, primaryColor, isDark]
    )
    const blobA = { cx: width - 80 * sx, cy: 16 * sy, r: 132 * unit }
    const blobB = { cx: 51 * sx, cy: height + 6 * sy, r: 118 * unit }
    const blobC = { cx: width - 159 * sx, cy: height + 1 * sy, r: 100 * unit }
    const blobD = { cx: 203 * sx, cy: 7 * sy, r: 72 * unit }
    const arcCx = width - 83 * sx
    const arcCy = 58 * sy
    const haloSize = 74 * unit
    const dW = 64 * sx
    const dH = 36 * sy
    const bSize = 64 * unit
    const aSize = 98 * unit
    const cSize = 56 * unit
    const playSize = 46 * unit

    return (
      <TouchableOpacity
        activeOpacity={0.88}
        onPress={onOpenDetail}
        accessibilityRole="button"
        accessibilityLabel={`${coverTitle}，${songs.length} 首，点击查看歌单`}
        style={[
          S.card,
          {
            height,
            borderRadius: RADIUS.rowWideCard,
            borderWidth: 1,
            borderColor: pal.cardBorder,
            backgroundColor: pal.canvasTop,
          },
        ]}
      >
        <LinearGradient
          colors={[pal.canvasTop, pal.canvasTop, pal.canvasBot]}
          locations={[0, 0.34, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        <Svg
          style={[StyleSheet.absoluteFill, { zIndex: 0 }]}
          width={width}
          height={height}
          pointerEvents="none"
        >
          <Defs>
            <RadialGradient id="auroraBlobA" gradientUnits="userSpaceOnUse" cx={blobA.cx} cy={blobA.cy} r={blobA.r}>
              <Stop offset="0" stopColor={pal.blobA} stopOpacity={pal.blobAOp} />
              <Stop offset="1" stopColor={pal.blobA} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id="auroraBlobB" gradientUnits="userSpaceOnUse" cx={blobB.cx} cy={blobB.cy} r={blobB.r}>
              <Stop offset="0" stopColor={pal.blobB} stopOpacity={pal.blobBOp} />
              <Stop offset="1" stopColor={pal.blobB} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id="auroraBlobC" gradientUnits="userSpaceOnUse" cx={blobC.cx} cy={blobC.cy} r={blobC.r}>
              <Stop offset="0" stopColor={pal.blobC} stopOpacity={pal.blobCOp} />
              <Stop offset="1" stopColor={pal.blobC} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id="auroraBlobD" gradientUnits="userSpaceOnUse" cx={blobD.cx} cy={blobD.cy} r={blobD.r}>
              <Stop offset="0" stopColor={pal.blobA} stopOpacity={pal.blobA4Op} />
              <Stop offset="1" stopColor={pal.blobA} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={width} height={height} fill="url(#auroraBlobA)" />
          <Rect width={width} height={height} fill="url(#auroraBlobB)" />
          <Rect width={width} height={height} fill="url(#auroraBlobC)" />
          <Rect width={width} height={height} fill="url(#auroraBlobD)" />
          <Circle
            cx={arcCx}
            cy={arcCy}
            r={70 * unit}
            fill="none"
            stroke={pal.arc}
            strokeWidth={unit}
            opacity={pal.arcOp[0]}
          />
          <Circle
            cx={arcCx}
            cy={arcCy}
            r={96 * unit}
            fill="none"
            stroke={pal.arc}
            strokeWidth={unit}
            opacity={pal.arcOp[1]}
            strokeDasharray={[2 * unit, 7 * unit]}
          />
          <Circle
            cx={arcCx}
            cy={arcCy}
            r={124 * unit}
            fill="none"
            stroke={pal.arc}
            strokeWidth={unit}
            opacity={pal.arcOp[2]}
          />
        </Svg>

        <LinearGradient
          colors={[pal.gloss, 'rgba(255,255,255,0)']}
          locations={[0, 0.3]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, { zIndex: 2 }]}
          pointerEvents="none"
        />
        <LinearGradient
          colors={[pal.scrimLeft, 'rgba(0,0,0,0)']}
          locations={[0, 0.58]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={[StyleSheet.absoluteFill, { zIndex: 2 }]}
          pointerEvents="none"
        />
        <LinearGradient
          colors={[pal.scrimBottom, pal.scrimMid, 'rgba(0,0,0,0)']}
          locations={[0, 0.26, 0.6]}
          start={{ x: 0.5, y: 1 }}
          end={{ x: 0.5, y: 0 }}
          style={[StyleSheet.absoluteFill, { zIndex: 2 }]}
          pointerEvents="none"
        />

        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            right: 126 * sx,
            top: 47 * sy,
            width: haloSize,
            height: haloSize,
            borderRadius: haloSize / 2,
            borderWidth: 1,
            borderColor: pal.glassSoft,
            zIndex: 3,
          }}
        />

        {songs[3] ? (
          <GlassCover
            url={songs[3].meta?.picUrl ?? undefined}
            w={dW}
            h={dH}
            radius={18 * unit}
            ringColor={pal.glassSoft}
            ringWidth={1}
            style={{
              right: 155 * sx,
              top: 10 * sy,
              transform: [{ rotate: '14deg' }],
              zIndex: 4,
              elevation: 4,
              shadowColor: '#000',
              shadowOpacity: isDark ? 0.36 : 0.18,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: 5 },
            }}
          />
        ) : null}

        {songs[1] ? (
          <GlassCover
            url={songs[1].meta?.picUrl ?? undefined}
            w={bSize}
            h={bSize}
            radius={bSize / 2}
            ringColor={pal.glass}
            ringWidth={2}
            style={{
              right: 131 * sx,
              top: 52 * sy,
              transform: [{ rotate: '6deg' }],
              zIndex: 5,
              elevation: 6,
              shadowColor: '#000',
              shadowOpacity: isDark ? 0.42 : 0.2,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 8 },
            }}
          />
        ) : null}

        {songs[0] ? (
          <GlassCover
            url={songs[0].meta?.picUrl ?? undefined}
            w={aSize}
            h={aSize}
            radius={26 * unit}
            ringColor={pal.glass}
            ringWidth={1.5}
            style={{
              right: 35 * sx,
              top: 2 * sy,
              transform: [{ rotate: '-8deg' }],
              zIndex: 6,
              elevation: 8,
              shadowColor: '#000',
              shadowOpacity: isDark ? 0.44 : 0.22,
              shadowRadius: 14,
              shadowOffset: { width: 0, height: 10 },
            }}
          />
        ) : null}

        {songs[2] ? (
          <GlassCover
            url={songs[2].meta?.picUrl ?? undefined}
            w={cSize}
            h={cSize}
            radius={17 * unit}
            ringColor={pal.glass}
            ringWidth={1.5}
            style={{
              right: 73 * sx,
              top: 102 * sy,
              transform: [{ rotate: '11deg' }],
              zIndex: 7,
              elevation: 7,
              shadowColor: '#000',
              shadowOpacity: isDark ? 0.4 : 0.2,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 7 },
            }}
          />
        ) : null}

        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 16 * sx,
            top: 16 * sy,
            right: 16 * sx,
            zIndex: 10,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 * sx }}>
            <Svg width={15 * unit} height={15 * unit} viewBox="0 0 24 24">
              <Path
                d="M12 1.8c.5 4.9 2.3 7.4 8.2 8.2v.1c-5.9.8-7.7 3.3-8.2 8.2h-.1c-.5-4.9-2.3-7.4-8.1-8.2V10c5.8-.8 7.6-3.3 8.1-8.2h.1Z"
                fill={pal.spark}
              />
              <Circle cx={19.2} cy={18.2} r={1.6} fill={pal.spark} opacity={0.75} />
            </Svg>
            <Text
              size={21}
              color={pal.ink}
              numberOfLines={1}
              style={{
                fontWeight: '600',
                letterSpacing: 0.4 * sx,
                textShadowColor: isDark ? 'rgba(0,0,0,0.22)' : 'transparent',
                textShadowOffset: { width: 0, height: 1 },
                textShadowRadius: 10 * unit,
              }}
            >
              {coverTitle}
            </Text>
          </View>
          <Text
            size={10.5}
            color={pal.hint}
            numberOfLines={1}
            style={{ marginTop: 3 * sy, letterSpacing: 0.2 * sx }}
          >
            {hintText}
          </Text>
        </View>

        <Text
          size={12}
          color={pal.sub}
          numberOfLines={1}
          style={{
            position: 'absolute',
            left: 16 * sx,
            bottom: 15 * sy,
            maxWidth: 190 * sx,
            zIndex: 10,
            fontWeight: '500',
            letterSpacing: 0.2 * sx,
          }}
        >
          {metaText}
        </Text>

        <View
          style={{
            position: 'absolute',
            right: 16 * sx,
            bottom: 16 * sy,
            width: playSize,
            height: playSize,
            zIndex: 20,
          }}
        >
          <View
            pointerEvents="none"
            style={[
              S.playRing,
              {
                left: -5 * unit,
                top: -5 * unit,
                width: playSize + 10 * unit,
                height: playSize + 10 * unit,
                borderRadius: (playSize + 10 * unit) / 2,
                borderColor: pal.glassSoft,
                opacity: 0.85,
              },
            ]}
          />
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={onPlay}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="播放每日精选"
            style={[
              S.playBtn,
              {
                width: playSize,
                height: playSize,
                borderRadius: playSize / 2,
                backgroundColor: 'rgba(255,255,255,0.96)',
                elevation: 6,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.42 : 0.24,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 8 },
              },
            ]}
          >
            <Icon name="play" rawSize={18 * unit} color={pal.playInk} />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    )
  }
)
