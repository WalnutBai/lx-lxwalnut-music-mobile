import { memo, useMemo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from 'react-native-svg'

import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { clamp, hslToRgb, parseColor, rgbToHsl, toCssRgb } from '@/utils/color'
import { Cover, cssHsl, normHue, rgbPair, type FeatureCardBaseProps } from './shared'

const derivePalette = (seed: string, primary: string, isDark: boolean) => {
  const rgb = parseColor(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(seed) ? seed : primary)
  const { h, s, l } = rgbToHsl(rgb)
  const neutral = s < 0.12
  const sat = neutral ? 0.02 : s
  const paperInk = hslToRgb(h, clamp(sat * 0.5, 0.03, 0.4), 0.16)
  const paper = isDark ? '#FFFDF7' : '#FFFDF8'
  const absA = hslToRgb(h, neutral ? 0.04 : clamp(sat * 0.8, 0.3, 0.7), isDark ? 0.3 : 0.52)
  const absB = hslToRgb(h, neutral ? 0.04 : clamp(sat * 0.7, 0.25, 0.6), isDark ? 0.16 : 0.36)
  const sealInk = hslToRgb(h, clamp(sat * 0.72, 0.2, 0.6), 0.36)
  const sealA = hslToRgb(h, clamp(sat * 0.5, 0.15, 0.4), 0.86)
  const sealB = hslToRgb(h, clamp(sat * 0.65, 0.2, 0.55), 0.74)
  const accent = hslToRgb(h, clamp(sat, neutral ? 0.02 : 0.45, 0.8), isDark ? 0.68 : 0.42)
  if (isDark) {
    const canvas = hslToRgb(h, clamp(sat * 0.9, neutral ? 0.02 : 0.24, 0.56), 0.19)
    const band = hslToRgb(h, clamp(sat * 0.72, neutral ? 0.02 : 0.18, 0.48), 0.115)
    const glow = hslToRgb(h, clamp(sat, neutral ? 0.02 : 0.28, 0.66), 0.38)
    const playIcon = hslToRgb(h, clamp(sat * 0.6, 0.04, 0.45), 0.15)
    return {
      canvas: toCssRgb(canvas),
      band: toCssRgb(band),
      glow: toCssRgb(glow),
      ring: 'rgba(255,255,255,0.13)',
      grain: 'rgba(255,255,255,0.14)',
      ink: '#FFFFFF',
      inkSub: 'rgba(255,255,255,0.82)',
      inkFaint: 'rgba(255,255,255,0.62)',
      paper,
      paperInk: toCssRgb(paperInk),
      tape: 'rgba(255,236,184,0.72)',
      playBg: paper,
      playIcon: toCssRgb(playIcon),
      cardBorder: 'rgba(255,255,255,0.10)',
      absA: toCssRgb(absA),
      absB: toCssRgb(absB),
      sealA: toCssRgb(sealA),
      sealB: toCssRgb(sealB),
      sealInk: toCssRgb(sealInk),
      accent: toCssRgb(accent),
      phInk: `rgba(${rgbPair(normHue(h), clamp(sat * 0.5, 0.03, 0.4), 0.16)},0.52)`,
    }
  }
  const bandL = clamp(0.52 + l * 0.24, 0.56, 0.66)
  const band = hslToRgb(h, clamp(sat * 0.98, neutral ? 0.02 : 0.32, 0.66), bandL)
  const canvas = hslToRgb(
    h,
    clamp(sat * 0.9, neutral ? 0.02 : 0.28, 0.62),
    clamp(bandL + 0.055, 0.62, 0.72)
  )
  const glow = hslToRgb(h, clamp(sat * 0.85, neutral ? 0.02 : 0.3, 0.58), 0.86)
  const ink = hslToRgb(h, clamp(sat * 0.55, 0.04, 0.42), 0.14)
  const inkSub = hslToRgb(h, clamp(sat * 0.5, 0.04, 0.38), 0.16)
  const inkFaint = hslToRgb(h, clamp(sat * 0.45, 0.04, 0.34), 0.22)
  return {
    canvas: toCssRgb(canvas),
    band: toCssRgb(band),
    glow: toCssRgb(glow),
    ring: `rgba(${rgbPair(h, clamp(sat * 0.55, 0.04, 0.42), 0.14)},0.15)`,
    grain: `rgba(${rgbPair(h, clamp(sat * 0.55, 0.04, 0.42), 0.14)},0.17)`,
    ink: toCssRgb(ink),
    inkSub: toCssRgb(inkSub),
    inkFaint: toCssRgb(inkFaint),
    paper,
    paperInk: toCssRgb(paperInk),
    tape: 'rgba(255,244,205,0.78)',
    playBg: toCssRgb(ink),
    playIcon: paper,
    cardBorder: 'rgba(255,255,255,0.36)',
    absA: toCssRgb(absA),
    absB: toCssRgb(absB),
    sealA: toCssRgb(sealA),
    sealB: toCssRgb(sealB),
    sealInk: toCssRgb(sealInk),
    accent: toCssRgb(accent),
    phInk: `rgba(${rgbPair(h, clamp(sat * 0.5, 0.03, 0.4), 0.16)},0.52)`,
  }
}

const S = StyleSheet.create({
  card: { overflow: 'hidden' },
  stage: { position: 'absolute', left: 0, right: 0, top: 0 },
  ring: { position: 'absolute', borderRadius: 999 },
  print: { position: 'absolute' },
  ticket: { position: 'absolute', backgroundColor: '#F4EDDF', borderRadius: 2, overflow: 'hidden' },
  tape: { position: 'absolute', borderRadius: 1, opacity: 0.9 },
  cap: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  capText: { fontWeight: '800' },
  capRule: { height: 1 },
  band: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'column' },
  eyebrow: { flexDirection: 'row', alignItems: 'center' },
  eyebrowDot: { borderRadius: 999 },
  row: { flexDirection: 'row', alignItems: 'center' },
  textCol: { flex: 1, minWidth: 0 },
  title: { fontWeight: '800' },
  meta: { fontWeight: '500' },
  btn: { alignItems: 'center', justifyContent: 'center' },
  pill: {
    position: 'absolute',
    height: 20,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  pillText: { fontWeight: '700' },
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
    isDaily,
    heartbeat,
    stream,
    playlist,
    iconName,
    platformLabel,
    platformColor,
    dateLabel,
    pillText,
    pillBusy,
    onPillPress,
    onCardPress,
    onPlayPress,
  }: FeatureCardBaseProps) => {
    const sx = width / 156
    const sy = height / 196
    const pal = useMemo(
      () => derivePalette(background, primaryColor, isDark),
      [background, primaryColor, isDark]
    )
    const p = pal
    const stageHeight = 124 * sy
    const bandHeight = 72 * sy
    const pad = (v: number) => v * Math.min(sx, sy)

    const print = (
      key: string,
      url: string | undefined,
      box: {
        left: number
        top: number
        w: number
        h: number
        padX: number
        padTop: number
        padBottom: number
        rotate: string
        z: number
      },
      caption?: string,
      isHeart?: boolean,
      playlistStack?: boolean
    ) => {
      const pw = box.w * sx
      const ph = box.h * sy
      const px = box.padX * sx
      const pt = box.padTop * sy
      const pb = box.padBottom * sy
      const innerW = Math.max(1, pw - px * 2)
      const innerH = Math.max(1, ph - pt - pb)
      const rotation = parseFloat(box.rotate)
      return (
        <View
          key={key}
          style={[
            S.print,
            {
              left: box.left * sx,
              top: box.top * sy,
              width: pw,
              height: ph,
              paddingLeft: px,
              paddingRight: px,
              paddingTop: pt,
              paddingBottom: pb,
              backgroundColor: p.paper,
              borderRadius: 2.5,
              transform: [{ rotate: `${rotation}deg` }],
              zIndex: box.z,
              elevation: 4,
              shadowColor: '#000',
              shadowOpacity: isDark ? 0.38 : 0.18,
              shadowRadius: 5,
              shadowOffset: { width: 0, height: 3 },
            },
            playlistStack
              ? {
                  borderRightWidth: 3 * sx,
                  borderBottomWidth: 3 * sy,
                  borderColor: 'rgba(255,253,247,0.55)',
                }
              : null,
          ]}
        >
          {isHeart ? (
            <View
              style={{
                width: innerW,
                height: innerH,
                borderRadius: 1,
                overflow: 'hidden',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: p.sealA,
              }}
            >
              <View
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  bottom: 0,
                  backgroundColor: p.sealB,
                  opacity: 0.35,
                }}
              />
              <Icon name="love-filled" rawSize={36 * Math.min(sx, sy)} color={p.sealInk} />
            </View>
          ) : (
            <View style={{ width: innerW, height: innerH, borderRadius: 1, overflow: 'hidden' }}>
              <Cover url={url} w={innerW} h={innerH} radius={1} />
            </View>
          )}
          {caption ? (
            <View style={S.cap}>
              <Text
                size={6}
                color={p.paperInk}
                numberOfLines={1}
                style={[S.capText, { letterSpacing: 0.7 * sx }]}
              >
                {caption}
              </Text>
              <View
                style={[
                  S.capRule,
                  { width: 8 * sx, backgroundColor: p.paperInk, opacity: 0.55 },
                ]}
              />
            </View>
          ) : null}
        </View>
      )
    }

    const btnIcon = (
      <Icon
        name={iconName as any}
        rawSize={(iconName === 'chevron-right' ? 15 : 13) * Math.min(sx, sy)}
        color={p.playIcon}
      />
    )

    const meta =
      heartbeat || !songName
        ? heartbeat
          ? songName || ''
          : '· · ·'
        : [songName, singer].filter(Boolean).join(' · ')

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onCardPress}
        accessibilityRole="button"
        accessibilityLabel={`${platformLabel ?? ''} ${label}`}
        style={[
          S.card,
          {
            width,
            height,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: p.cardBorder,
            backgroundColor: p.canvas,
          },
        ]}
      >
        <View style={[S.stage, { height: stageHeight }]}>
          <Svg
            style={StyleSheet.absoluteFill}
            width={width}
            height={stageHeight}
            pointerEvents="none"
          >
            <Defs>
              <RadialGradient
                id="featureEditorialGlow"
                gradientUnits="userSpaceOnUse"
                cx={width * 0.24}
                cy={stageHeight * 0.3}
                r={110 * sx}
              >
                <Stop offset="0" stopColor={p.glow} stopOpacity={0.5} />
                <Stop offset="0.72" stopColor={p.glow} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width={width} height={stageHeight} fill="url(#featureEditorialGlow)" />
          </Svg>
          <View
            pointerEvents="none"
            style={[
              S.ring,
              {
                left: 22 * sx,
                top: 14 * sy,
                width: 88 * sx,
                height: 88 * sx,
                borderWidth: 1,
                borderColor: p.ring,
              },
            ]}
          />

          <View
            pointerEvents="none"
            style={[
              S.ticket,
              {
                left: 103 * sx,
                top: 80 * sy,
                width: 34 * sx,
                height: 62 * sy,
                padding: pad(4),
                transform: [{ rotate: '12deg' }],
                zIndex: 4,
                elevation: 4,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.35 : 0.16,
                shadowRadius: 4,
                shadowOffset: { width: 0, height: 2 },
              },
            ]}
          >
            <View style={{ width: 26 * sx, height: 26 * sx, borderRadius: 1, overflow: 'hidden' }}>
              <Cover url={covers[3]} w={26 * sx} h={26 * sx} radius={1} />
            </View>
            <View
              style={{
                marginTop: 3 * sy,
                borderTopWidth: 1,
                borderStyle: 'dashed',
                borderTopColor: 'rgba(43,38,34,0.5)',
              }}
            />
            <Text
              size={5}
              color="rgba(43,38,34,0.72)"
              numberOfLines={1}
              style={{ marginTop: 2 * sy, fontWeight: '800', letterSpacing: 0.6 * sx }}
            >
              SIDE B
            </Text>
            <View style={{ marginTop: 2 * sy, flexDirection: 'row', height: 12 * sy, gap: 1 * sx }}>
              {[2, 1, 3, 1, 2, 1, 3, 1].map((w, i) => (
                <View
                  key={i}
                  style={{ width: w * sx, height: '100%', backgroundColor: 'rgba(43,38,34,0.74)' }}
                />
              ))}
            </View>
          </View>

          {print(
            'b',
            covers[1],
            {
              left: 97,
              top: 34,
              w: 46,
              h: 62,
              padX: 5,
              padTop: 5,
              padBottom: 11,
              rotate: '8',
              z: 2,
            },
            '02'
          )}
          {print(
            'a',
            covers[0],
            {
              left: 10,
              top: 18,
              w: 76,
              h: 88,
              padX: 7,
              padTop: 7,
              padBottom: 17,
              rotate: '-5.5',
              z: 3,
            },
            dateLabel || 'NO.01',
            heartbeat,
            !!playlist
          )}
          {print(
            'c',
            covers[2],
            {
              left: -4,
              top: 84,
              w: 40,
              h: 50,
              padX: 5,
              padTop: 5,
              padBottom: 10,
              rotate: '-11',
              z: 4,
            },
            undefined
          )}

          <View
            pointerEvents="none"
            style={[
              S.tape,
              {
                left: 14 * sx,
                top: 12 * sy,
                width: 28 * sx,
                height: 9 * sy,
                backgroundColor: p.tape,
                transform: [{ rotate: '-25deg' }],
                zIndex: 5,
              },
            ]}
          />
          <View
            pointerEvents="none"
            style={[
              S.tape,
              {
                left: 10 * sx,
                top: 82 * sy,
                width: 20 * sx,
                height: 7 * sy,
                backgroundColor: p.tape,
                transform: [{ rotate: '30deg' }],
                zIndex: 5,
              },
            ]}
          />
        </View>

        <View
          style={[
            S.band,
            {
              height: bandHeight,
              paddingHorizontal: 12 * sx,
              paddingTop: 8 * sy,
              paddingBottom: 10 * sy,
              backgroundColor: p.band,
              zIndex: 6,
              elevation: 8,
              shadowColor: '#000',
              shadowOpacity: isDark ? 0.36 : 0.2,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: -4 },
            },
          ]}
        >
          <View style={[S.eyebrow, { height: 11 * sy, gap: 4 * sx }]}>
            <View
              style={[
                S.eyebrowDot,
                { width: 5 * sx, height: 5 * sx, backgroundColor: platformColor ?? p.accent },
              ]}
            />
            <Text
              size={8}
              color={p.inkSub}
              numberOfLines={1}
              style={{ fontWeight: '700', letterSpacing: 0.55 * sx, flexShrink: 1 }}
            >
              {`${platformLabel ?? ''}${dateLabel ? ` · ${dateLabel}` : ''}`}
            </Text>
            {stream && !heartbeat ? (
              <Text size={10} color={p.inkSub} style={{ opacity: 0.8 }}>
                ≈
              </Text>
            ) : null}
          </View>
          <View style={[S.row, { marginTop: 4 * sy, flex: 1, gap: 6 * sx }]}>
            <View style={S.textCol}>
              <Text
                size={17}
                color={p.ink}
                numberOfLines={1}
                style={[S.title, { letterSpacing: 0.4 * sx }]}
              >
                {label}
              </Text>
              <Text
                size={9.5}
                color={p.inkSub}
                numberOfLines={1}
                style={[S.meta, { marginTop: 2 * sy }]}
              >
                {meta}
              </Text>
            </View>
            {isDaily && !heartbeat ? (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={onPlayPress}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`播放${label}`}
                style={[
                  S.btn,
                  {
                    width: 36 * sx,
                    height: 36 * sx,
                    borderRadius: 18 * sx,
                    backgroundColor: p.playBg,
                    elevation: 4,
                    shadowColor: '#000',
                    shadowOpacity: 0.25,
                    shadowRadius: 5,
                    shadowOffset: { width: 0, height: 3 },
                  },
                ]}
              >
                {btnIcon}
              </TouchableOpacity>
            ) : (
              <View
                style={[
                  S.btn,
                  {
                    width: 36 * sx,
                    height: 36 * sx,
                    borderRadius: 18 * sx,
                    backgroundColor: p.playBg,
                    elevation: 4,
                    shadowColor: '#000',
                    shadowOpacity: 0.25,
                    shadowRadius: 5,
                    shadowOffset: { width: 0, height: 3 },
                  },
                ]}
              >
                {btnIcon}
              </View>
            )}
          </View>
        </View>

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
                top: 8 * sy,
                right: 8 * sx,
                maxWidth: 66 * sx,
                backgroundColor: p.paper,
                zIndex: 10,
                elevation: 5,
                shadowColor: '#000',
                shadowOpacity: 0.22,
                shadowRadius: 4,
                shadowOffset: { width: 0, height: 2 },
              },
            ]}
          >
            <Text size={9} color={p.paperInk} numberOfLines={1} style={S.pillText}>
              {pillBusy ? '···' : pillText}
            </Text>
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>
    )
  }
)
