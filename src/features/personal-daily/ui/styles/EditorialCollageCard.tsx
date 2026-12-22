import { memo, useMemo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import LinearGradient from 'react-native-linear-gradient'
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from 'react-native-svg'

import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { clamp, hslToRgb, parseColor, rgbToHsl, toCssRgb, toCssRgba } from '@/utils/color'
import { RADIUS } from '@/theme/sectionMetrics'
import { Cover, normHue, type DailyStyleCardProps } from './shared'

const BASE_W = 369
const BASE_H = 160

const rgbCss = (rgb: { r: number; g: number; b: number }, a = 1) =>
  a === 1 ? toCssRgb(rgb) : toCssRgba(rgb, a)
const rgbPair = (rgb: { r: number; g: number; b: number }) =>
  `${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)}`

const deriveEditorialPalette = (dominant: string | undefined, primary: string, dark: boolean) => {
  const seed = dominant || primary || '#4F6BED'
  const rgb = parseColor(seed)
  const { h, s, l } = rgbToHsl(rgb)
  const neutral = s < 0.08
  const sat = neutral ? 0.02 : s
  const paperInk = hslToRgb(h, clamp(sat * 0.5, 0.03, 0.4), 0.16)
  if (dark) {
    const canvas = hslToRgb(h, clamp(sat * 0.9, neutral ? 0.02 : 0.26, 0.58), 0.19)
    const glow = hslToRgb(h, clamp(sat, neutral ? 0.02 : 0.32, 0.68), 0.38)
    const scrim = hslToRgb(h, clamp(sat * 0.72, neutral ? 0.02 : 0.2, 0.5), 0.115)
    const accent = hslToRgb(h, clamp(sat, neutral ? 0.02 : 0.45, 0.8), 0.68)
    const playIcon = hslToRgb(h, clamp(sat * 0.6, 0.04, 0.45), 0.15)
    return {
      canvas: rgbCss(canvas),
      canvasRgb: rgbPair(canvas),
      scrimRgb: rgbPair(scrim),
      glow: rgbCss(glow, 0.42),
      ring: 'rgba(255,255,255,0.13)',
      grain: 'rgba(255,255,255,0.14)',
      ink: '#FFFFFF',
      inkSub: 'rgba(255,255,255,0.80)',
      inkFaint: 'rgba(255,255,255,0.60)',
      accent: rgbCss(accent),
      paper: '#FFFDF7',
      paperInk: rgbCss(paperInk),
      tape: 'rgba(255,236,184,0.72)',
      playBg: '#FFFDF7',
      playIcon: rgbCss(playIcon),
      cardBorder: 'rgba(255,255,255,0.10)',
      shadeRgb: '0,0,0',
      shadeA: 0.22,
    }
  }
  const canvas = hslToRgb(
    h,
    clamp(sat * 0.92, neutral ? 0.02 : 0.32, 0.64),
    clamp(0.58 + l * 0.22, 0.64, 0.74)
  )
  const glow = hslToRgb(h, clamp(sat * 0.85, neutral ? 0.02 : 0.3, 0.58), 0.86)
  const ink = hslToRgb(h, clamp(sat * 0.55, 0.04, 0.42), 0.15)
  const inkSub = hslToRgb(h, clamp(sat * 0.5, 0.04, 0.38), 0.26)
  const inkFaint = hslToRgb(h, clamp(sat * 0.45, 0.04, 0.34), 0.32)
  const accent = hslToRgb(h, clamp(sat, neutral ? 0.04 : 0.52, 0.82), 0.42)
  return {
    canvas: rgbCss(canvas),
    canvasRgb: rgbPair(canvas),
    scrimRgb: rgbPair(canvas),
    glow: rgbCss(glow, 0.55),
    ring: toCssRgba(ink, 0.14),
    grain: toCssRgba(ink, 0.16),
    ink: rgbCss(ink),
    inkSub: rgbCss(inkSub),
    inkFaint: rgbCss(inkFaint),
    accent: rgbCss(accent),
    paper: '#FFFDF8',
    paperInk: rgbCss(paperInk),
    tape: 'rgba(255,244,205,0.78)',
    playBg: rgbCss(ink),
    playIcon: '#FFFDF8',
    cardBorder: 'rgba(255,255,255,0.35)',
    shadeRgb: rgbPair(ink),
    shadeA: 0.07,
  }
}

const S = StyleSheet.create({
  card: {
    width: '100%',
    overflow: 'hidden',
  },
  shard: { position: 'absolute' },
  polaroid: { borderRadius: 3 },
  photo: { width: '100%', overflow: 'hidden', borderRadius: 1.5 },
  caption: {
    position: 'absolute',
    bottom: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  captionText: { fontWeight: '800', letterSpacing: 1.1 },
  captionRule: { height: 1 },
  tape: { position: 'absolute', borderRadius: 1, opacity: 0.9 },
  ticket: {
    position: 'absolute',
    padding: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  ticketImg: { width: '100%', borderRadius: 1, overflow: 'hidden' },
  ticketPerf: { borderTopWidth: 1, borderStyle: 'dashed' },
  ticketWord: { fontWeight: '800', letterSpacing: 0.7 },
  ticketBars: { flexDirection: 'row', alignItems: 'stretch' },
  ticketBar: { height: '100%' },
  content: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 8,
  },
  eyebrow: { flexDirection: 'row', alignItems: 'center' },
  eyebrowDot: { borderRadius: 99 },
  title: { fontWeight: '800' },
  meta: { fontWeight: '500' },
  footer: {
    marginTop: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  detailLink: { fontWeight: '600' },
  playBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})

export default memo(
  ({
    width,
    height,
    songs,
    coverTitle,
    hintText,
    metaText,
    dateLabel,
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
      () => deriveEditorialPalette(dominantColor, primaryColor, isDark),
      [dominantColor, primaryColor, isDark]
    )
    const grainDots = useMemo(() => {
      let seed = 712367
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 4294967296
      }
      const dots: Array<{ x: number; y: number; r: number; opacity: number }> = []
      for (let i = 0; i < 90; i++) {
        const x = (0.36 + rnd() * 0.64) * width
        const y = rnd() * height
        dots.push({ x, y, r: Math.max(0.7, 1 * unit), opacity: 0.12 + rnd() * 0.1 })
      }
      return dots
    }, [width, height, unit])

    const polaroidPadding = Math.max(4, 7 * unit)
    const smallPadding = Math.max(3, 6 * unit)
    const photoA = Math.max(1, 120 * sy - polaroidPadding - 18 * sy)
    const photoB = Math.max(1, 78 * sy - smallPadding - 14 * sy)
    const photoC = Math.max(1, 64 * sy - smallPadding - 11 * sy)
    const ticketW = 42 * sx
    const ticketH = 82 * sy
    const barWidths = [2, 1, 3, 1, 2, 1, 3, 1, 2]

    return (
      <TouchableOpacity
        activeOpacity={0.86}
        onPress={onOpenDetail}
        accessibilityRole="button"
        accessibilityLabel={`${coverTitle}，${songs.length} 首，点击查看歌单`}
        style={[
          S.card,
          {
            height,
            borderRadius: RADIUS.rowWideCard,
            backgroundColor: pal.canvas,
            borderWidth: 1,
            borderColor: pal.cardBorder,
          },
        ]}
      >
        <Svg style={StyleSheet.absoluteFill} width={width} height={height} pointerEvents="none">
          <Defs>
            <RadialGradient
              id="editorialGlow"
              gradientUnits="userSpaceOnUse"
              cx={width * 0.17}
              cy={height * 0.22}
              r={125 * sx}
            >
              <Stop offset="0" stopColor={pal.glow} stopOpacity={1} />
              <Stop offset="0.7" stopColor={pal.glow} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={width} height={height} fill="url(#editorialGlow)" />
          {grainDots.map((dot, index) => (
            <Circle key={index} cx={dot.x} cy={dot.y} r={dot.r} fill={pal.grain} opacity={dot.opacity * 0.55} />
          ))}
        </Svg>

        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 16 * sx,
            top: 27 * sy,
            width: 118 * unit,
            height: 118 * unit,
            borderRadius: 59 * unit,
            borderWidth: 1,
            borderColor: pal.ring,
            zIndex: 0,
          }}
        />

        {songs[3] ? (
          <View
            style={[
              S.ticket,
              {
                left: 126 * sx,
                top: 86 * sy,
                width: ticketW,
                height: ticketH,
                backgroundColor: '#F4EDDF',
                transform: [{ rotate: '13deg' }],
                zIndex: 6,
                elevation: 5,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.38 : 0.18,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 5 },
              },
            ]}
          >
            <View style={[S.ticketImg, { height: 34 * unit }]}>
              <Cover
                url={songs[3].meta?.picUrl ?? undefined}
                w={34 * unit}
                h={34 * unit}
                radius={1}
              />
            </View>
            <View
              style={[S.ticketPerf, { marginTop: 4 * sy, borderTopColor: 'rgba(43,38,34,0.5)' }]}
            />
            <Text
              size={6}
              color="rgba(43,38,34,0.72)"
              numberOfLines={1}
              style={[S.ticketWord, { marginTop: 3 * sy, letterSpacing: 0.7 * unit }]}
            >
              SIDE B
            </Text>
            <View style={[S.ticketBars, { marginTop: 3 * sy, height: 14 * sy, gap: 1.5 * sx }]}>
              {barWidths.map((w, i) => (
                <View
                  key={i}
                  style={[S.ticketBar, { width: w * sx, backgroundColor: 'rgba(43,38,34,0.74)' }]}
                />
              ))}
            </View>
          </View>
        ) : null}

        {songs[1] ? (
          <View
            style={[
              S.polaroid,
              S.shard,
              {
                left: 106 * sx,
                top: -8 * sy,
                width: 56 * sx,
                height: 78 * sy,
                paddingHorizontal: smallPadding,
                paddingTop: smallPadding,
                paddingBottom: 14 * sy,
                backgroundColor: pal.paper,
                transform: [{ rotate: '8deg' }],
                zIndex: 4,
                elevation: 5,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.36 : 0.16,
                shadowRadius: 7,
                shadowOffset: { width: 0, height: 4 },
              },
            ]}
          >
            <View style={[S.photo, { height: photoB }]}>
              <Cover
                url={songs[1].meta?.picUrl ?? undefined}
                w={Math.max(1, 56 * sx - smallPadding * 2)}
                h={photoB}
                radius={1.5}
              />
            </View>
            <View
              style={[
                S.caption,
                { left: 6 * unit, right: 6 * unit, bottom: 3 * sy },
              ]}
            >
              <Text
                size={7}
                color={pal.paperInk}
                style={[S.captionText, { letterSpacing: 1.1 * unit }]}
              >
                02
              </Text>
              <View
                style={[
                  S.captionRule,
                  { width: 12 * unit, backgroundColor: pal.paperInk, opacity: 0.55 },
                ]}
              />
            </View>
          </View>
        ) : null}

        {songs[0] ? (
          <View
            style={[
              S.polaroid,
              S.shard,
              {
                left: 20 * sx,
                top: 20 * sy,
                width: 100 * sx,
                height: 120 * sy,
                paddingHorizontal: polaroidPadding,
                paddingTop: polaroidPadding,
                paddingBottom: 18 * sy,
                backgroundColor: pal.paper,
                transform: [{ rotate: '-6.5deg' }],
                zIndex: 3,
                elevation: 7,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.42 : 0.2,
                shadowRadius: 10,
                shadowOffset: { width: 0, height: 7 },
              },
            ]}
          >
            <View style={[S.photo, { height: photoA }]}>
              <Cover
                url={songs[0].meta?.picUrl ?? undefined}
                w={Math.max(1, 100 * sx - polaroidPadding * 2)}
                h={photoA}
                radius={1.5}
              />
            </View>
            <View style={[S.caption, { left: 8 * sx, right: 7 * sx }]}>
              <Text
                size={7.5}
                color={pal.paperInk}
                style={[S.captionText, { letterSpacing: 1.1 * unit }]}
              >
                NO.01
              </Text>
              <View
                style={[
                  S.captionRule,
                  { width: 12 * unit, backgroundColor: pal.paperInk, opacity: 0.55 },
                ]}
              />
            </View>
          </View>
        ) : null}

        {songs[2] ? (
          <View
            style={[
              S.polaroid,
              S.shard,
              {
                left: -2 * sx,
                top: 104 * sy,
                width: 52 * sx,
                height: 64 * sy,
                paddingHorizontal: smallPadding,
                paddingTop: smallPadding,
                paddingBottom: 11 * sy,
                backgroundColor: pal.paper,
                transform: [{ rotate: '-12deg' }],
                zIndex: 5,
                elevation: 5,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.36 : 0.16,
                shadowRadius: 7,
                shadowOffset: { width: 0, height: 4 },
              },
            ]}
          >
            <View style={[S.photo, { height: photoC }]}>
              <Cover
                url={songs[2].meta?.picUrl ?? undefined}
                w={Math.max(1, 52 * sx - smallPadding * 2)}
                h={photoC}
                radius={1.5}
              />
            </View>
          </View>
        ) : null}

        <View
          pointerEvents="none"
          style={[
            S.tape,
            {
              left: 24 * sx,
              top: 12 * sy,
              width: 36 * sx,
              height: 11 * sy,
              backgroundColor: pal.tape,
              transform: [{ rotate: '-26deg' }],
              zIndex: 7,
            },
          ]}
        />
        <View
          pointerEvents="none"
          style={[
            S.tape,
            {
              left: 22 * sx,
              top: 100 * sy,
              width: 30 * sx,
              height: 10 * sy,
              backgroundColor: pal.tape,
              transform: [{ rotate: '30deg' }],
              zIndex: 7,
            },
          ]}
        />

        <LinearGradient
          colors={[
            `rgba(${pal.canvasRgb},0)`,
            `rgba(${pal.canvasRgb},0)`,
            `rgba(${pal.canvasRgb},0.3)`,
            `rgba(${pal.canvasRgb},0.90)`,
            `rgba(${pal.canvasRgb},0.985)`,
            `rgb(${pal.canvasRgb})`,
            `rgb(${pal.scrimRgb})`,
          ]}
          locations={[0, 0.1, 0.28, 0.4, 0.46, 0.47, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={[StyleSheet.absoluteFill, { zIndex: 7 }]}
          pointerEvents="none"
        />
        <LinearGradient
          colors={[
            `rgba(${pal.shadeRgb},0)`,
            `rgba(${pal.shadeRgb},0)`,
            `rgba(${pal.shadeRgb},${pal.shadeA})`,
          ]}
          locations={[0, 0.46, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={[StyleSheet.absoluteFill, { zIndex: 7 }]}
          pointerEvents="none"
        />

        <View
          pointerEvents="box-none"
          style={[
            S.content,
            {
              left: 170 * sx,
              right: 14 * sx,
              paddingTop: 19 * sy,
              paddingBottom: 13 * sy,
            },
          ]}
        >
          <View style={[S.eyebrow, { height: 11 * sy }]}>
            <View
              style={[
                S.eyebrowDot,
                { width: 5 * unit, height: 5 * unit, backgroundColor: pal.accent, marginRight: 5 * sx },
              ]}
            />
            <Text
              size={9}
              color={pal.inkFaint}
              numberOfLines={1}
              style={{ fontWeight: '700', letterSpacing: 1.5 * unit }}
            >
              {`DAILY EDIT${dateLabel ? ` · ${dateLabel}` : ''}`}
            </Text>
          </View>
          <Text
            size={22}
            color={pal.ink}
            numberOfLines={1}
            style={[S.title, { marginTop: 6 * sy, letterSpacing: 1 * sx }]}
          >
            {coverTitle}
          </Text>
          <Text
            size={11.5}
            color={pal.inkSub}
            numberOfLines={1}
            style={[S.meta, { marginTop: 5 * sy }]}
          >
            {metaText}
          </Text>
          <Text
            size={10}
            color={pal.inkFaint}
            numberOfLines={1}
            style={{ marginTop: 2 * sy }}
          >
            {hintText}
          </Text>
          <View style={[S.footer, { height: 44 * sy }]}>
            <Text
              size={10.5}
              color={pal.inkSub}
              numberOfLines={1}
              style={[S.detailLink, { letterSpacing: 0.4 * unit }]}
            >
              查看歌单 ›
            </Text>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={onPlay}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="播放每日精选"
              style={[
                S.playBtn,
                {
                  width: 44 * unit,
                  height: 44 * unit,
                  borderRadius: 22 * unit,
                  backgroundColor: pal.playBg,
                  elevation: 5,
                  shadowColor: '#000',
                  shadowOpacity: isDark ? 0.35 : 0.2,
                  shadowRadius: 8,
                  shadowOffset: { width: 0, height: 4 },
                },
              ]}
            >
              <Icon name="play" rawSize={15 * unit} color={pal.playIcon} />
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    )
  }
)
