import { memo, useMemo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import LinearGradient from 'react-native-linear-gradient'
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg'

import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { clamp, hslToRgb, parseColor, rgbToHsl, toCssRgb, toCssRgba } from '@/utils/color'
import { Cover, cssHsl, normHue, type FeatureCardBaseProps } from './shared'

const derivePalette = (seed: string, primary: string, isDark: boolean) => {
  const valid = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(seed)
  const rgb = parseColor(valid ? seed : primary)
  const { h, s } = rgbToHsl(rgb)
  const cs = clamp(s * 0.9 + 0.06, 0.1, 0.58)
  const bs = clamp(s + 0.25, 0.18, 0.86)
  const ps = clamp(s + 0.2, 0.22, 0.72)
  const playInk = cssHsl(h, ps, 0.36)
  if (isDark) {
    const ink = '#ffffff'
    return {
      canvasTop: cssHsl(h, cs, 0.15),
      canvasBot: cssHsl(h + 14, cs * 0.92, 0.085),
      blobA: cssHsl(h + 10, bs, 0.58),
      blobB: cssHsl(h - 34, bs, 0.6),
      blobC: cssHsl(h + 48, bs * 0.94, 0.52),
      blobAOp: 0.9,
      blobBOp: 0.62,
      blobCOp: 0.52,
      blobA4Op: 0.45,
      ink,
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
      arcOp: [0.55, 0.32, 0.18],
      playInk,
      playRing: 'rgba(255,255,255,0.65)',
    }
  }
  const ink = hslToRgb(normHue(h), 0.46, 0.16)
  return {
    canvasTop: cssHsl(h, cs * 0.82, 0.895),
    canvasBot: cssHsl(h + 10, cs * 0.78, 0.835),
    blobA: cssHsl(h + 10, bs, 0.66),
    blobB: cssHsl(h - 34, bs, 0.72),
    blobC: cssHsl(h + 48, bs * 0.94, 0.62),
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
    scrimBottom: 'rgba(255,255,255,0.8)',
    scrimMid: 'rgba(255,255,255,0.34)',
    scrimLeft: 'rgba(255,255,255,0.54)',
    cardBorder: 'rgba(255,255,255,0.86)',
    gloss: 'rgba(255,255,255,0.46)',
    arc: 'rgba(255,255,255,0.88)',
    arcOp: [0.7, 0.4, 0.22],
    playInk,
    playRing: 'rgba(255,255,255,0.65)',
    countBg: 'rgba(255,255,255,0.6)',
  }
}

const S = StyleSheet.create({
  card: { overflow: 'hidden' },
  cover: { position: 'absolute', overflow: 'hidden' },
  halo: { position: 'absolute', borderRadius: 999, borderWidth: 1 },
  titleRow: { position: 'absolute', flexDirection: 'row', alignItems: 'center' },
  countChip: {
    position: 'absolute',
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 7,
    height: 20,
  },
  pill: {
    position: 'absolute',
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  track: { position: 'absolute', fontWeight: '600' },
  sub: { position: 'absolute', fontWeight: '500' },
  playWrap: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  playCircle: { alignItems: 'center', justifyContent: 'center' },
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
    <View style={[S.cover, style, { width: w, height: h, borderRadius: radius }]}>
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
    const blob1 = { cx: width - 34 * sx, cy: 18 * sy, r: 82 * u }
    const blob2 = { cx: 23 * sx, cy: height - 13 * sy, r: 72 * u }
    const blob3 = { cx: width - 38 * sx, cy: height - 28 * sy, r: 64 * u }
    const blob4 = { cx: 82 * sx, cy: 4 * sy, r: 46 * u }
    const arcCx = width * 0.72
    const arcCy = height * 0.36
    const playSize = 40 * u
    const countLabel = playlist ? '歌单' : count > 0 ? `${count} 首` : ''

    const iconNode = (
      <Icon
        name={iconName as any}
        rawSize={(iconName === 'chevron-right' ? 15 : 16) * u}
        color={pal.playInk}
      />
    )
    const playBody = (
      <View
        style={[
          S.playCircle,
          {
            width: playSize,
            height: playSize,
            borderRadius: playSize / 2,
            backgroundColor: 'rgba(255,255,255,0.96)',
          },
        ]}
      >
        {iconNode}
      </View>
    )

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
            <RadialGradient id="featureAurora1" gradientUnits="userSpaceOnUse" cx={blob1.cx} cy={blob1.cy} r={blob1.r}>
              <Stop offset="0" stopColor={pal.blobA} stopOpacity={pal.blobAOp} />
              <Stop offset="1" stopColor={pal.blobA} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id="featureAurora2" gradientUnits="userSpaceOnUse" cx={blob2.cx} cy={blob2.cy} r={blob2.r}>
              <Stop offset="0" stopColor={pal.blobB} stopOpacity={pal.blobBOp} />
              <Stop offset="1" stopColor={pal.blobB} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id="featureAurora3" gradientUnits="userSpaceOnUse" cx={blob3.cx} cy={blob3.cy} r={blob3.r}>
              <Stop offset="0" stopColor={pal.blobC} stopOpacity={pal.blobCOp} />
              <Stop offset="1" stopColor={pal.blobC} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id="featureAurora4" gradientUnits="userSpaceOnUse" cx={blob4.cx} cy={blob4.cy} r={blob4.r}>
              <Stop offset="0" stopColor={pal.blobA} stopOpacity={pal.blobA4Op} />
              <Stop offset="1" stopColor={pal.blobA} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={width} height={height} fill="url(#featureAurora1)" />
          <Rect width={width} height={height} fill="url(#featureAurora2)" />
          <Rect width={width} height={height} fill="url(#featureAurora3)" />
          <Rect width={width} height={height} fill="url(#featureAurora4)" />
          <Circle cx={arcCx} cy={arcCy} r={52 * u} fill="none" stroke={pal.arc} strokeWidth={u} opacity={pal.arcOp[0]} />
          <Circle cx={arcCx} cy={arcCy} r={70 * u} fill="none" stroke={pal.arc} strokeWidth={u} opacity={pal.arcOp[1]} strokeDasharray={[2 * u, 6 * u]} />
          <Circle cx={arcCx} cy={arcCy} r={92 * u} fill="none" stroke={pal.arc} strokeWidth={u} opacity={pal.arcOp[2]} />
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

        {!heartbeat ? (
          <>
            <View
              pointerEvents="none"
              style={[
                S.halo,
                {
                  left: 58 * sx,
                  top: 48 * sy,
                  width: 96 * u,
                  height: 96 * u,
                  borderRadius: 48 * u,
                  borderColor: pal.glassSoft,
                  zIndex: 3,
                },
              ]}
            />
            {covers[0] ? (
              <GlassCover
                url={covers[0]}
                w={84 * u}
                h={84 * u}
                radius={24 * u}
                ringColor={pal.glass}
                ringWidth={1.5}
                style={{
                  right: 8 * sx,
                  top: 54 * sy,
                  transform: [{ rotate: '-6deg' }],
                  zIndex: 6,
                  elevation: 6,
                  shadowColor: '#000',
                  shadowOpacity: isDark ? 0.42 : 0.2,
                  shadowRadius: 10,
                  shadowOffset: { width: 0, height: 7 },
                }}
              />
            ) : null}
            {covers[1] ? (
              <GlassCover
                url={covers[1]}
                w={42 * u}
                h={42 * u}
                radius={21 * u}
                ringColor={pal.glass}
                ringWidth={1.5}
                style={{
                  left: 12 * sx,
                  top: 84 * sy,
                  transform: [{ rotate: '8deg' }],
                  zIndex: 5,
                  elevation: 5,
                  shadowColor: '#000',
                  shadowOpacity: isDark ? 0.38 : 0.18,
                  shadowRadius: 8,
                  shadowOffset: { width: 0, height: 5 },
                }}
              />
            ) : null}
          </>
        ) : (
          <View
            style={{
              position: 'absolute',
              left: 67 * sx,
              top: 57 * sy,
              width: 78 * u,
              height: 78 * u,
              borderRadius: 39 * u,
              borderWidth: 1.5,
              borderColor: pal.glass,
              backgroundColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.5)',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 6,
            }}
          >
            <Icon name="love-filled" rawSize={34 * u} color={pal.ink} />
          </View>
        )}

        <View
          pointerEvents="none"
          style={[
            S.titleRow,
            {
              left: 12 * sx,
              top: 11 * sy,
              gap: 4 * sx,
              maxWidth: 102 * sx,
              zIndex: 10,
            },
          ]}
        >
          <Svg width={12 * u} height={12 * u} viewBox="0 0 24 24">
            <Path
              d="M12 1.8c.5 4.9 2.3 7.4 8.2 8.2v.1c-5.9.8-7.7 3.3-8.2 8.2h-.1c-.5-4.9-2.3-7.4-8.1-8.2V10c5.8-.8 7.6-3.3 8.1-8.2h.1Z"
              fill={pal.spark}
            />
            <Circle cx={19.2} cy={18.2} r={1.6} fill={pal.spark} opacity={0.75} />
          </Svg>
          <Text
            size={16}
            color={pal.ink}
            numberOfLines={1}
            style={{
              fontWeight: '600',
              textShadowColor: isDark ? 'rgba(0,0,0,0.22)' : 'transparent',
              textShadowOffset: { width: 0, height: 1 },
              textShadowRadius: 8 * u,
            }}
          >
            {label}
          </Text>
        </View>

        {countLabel && !heartbeat ? (
          <View
            pointerEvents="none"
            style={[
              S.countChip,
              {
                right: 10 * sx,
                top: 13 * sy,
                backgroundColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.62)',
                borderWidth: 1,
                borderColor: pal.glassSoft,
                zIndex: 10,
              },
            ]}
          >
            <Text size={9.5} color={pal.ink} numberOfLines={1} style={{ fontWeight: '600' }}>
              {countLabel}
            </Text>
          </View>
        ) : null}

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
                left: 12 * sx,
                top: 38 * sy,
                height: 22 * u,
                maxWidth: 92 * sx,
                borderColor: pal.glassSoft,
                backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.62)',
                zIndex: 12,
              },
            ]}
          >
            <Text size={10} color={pal.ink} numberOfLines={1} style={{ fontWeight: '600' }}>
              {pillBusy ? '···' : pillText}
            </Text>
          </TouchableOpacity>
        ) : null}

        {heartbeat || songName ? (
          <Text
            size={12.5}
            color={pal.ink}
            numberOfLines={1}
            style={[
              S.track,
              {
                left: 12 * sx,
                bottom: 31 * sy,
                maxWidth: 84 * sx,
                zIndex: 10,
                textShadowColor: isDark ? 'rgba(0,0,0,0.22)' : 'transparent',
                textShadowOffset: { width: 0, height: 1 },
                textShadowRadius: 7 * u,
              },
            ]}
          >
            {heartbeat ? songName : songName}
          </Text>
        ) : null}
        {!heartbeat && singer ? (
          <Text
            size={10.5}
            color={pal.sub}
            numberOfLines={1}
            style={[
              S.sub,
              {
                left: 12 * sx,
                bottom: 13 * sy,
                maxWidth: 84 * sx,
                zIndex: 10,
                letterSpacing: 0.1 * u,
              },
            ]}
          >
            {singer}
          </Text>
        ) : null}

        <View
          style={{
            position: 'absolute',
            right: 12 * sx,
            bottom: 12 * sy,
            width: playSize,
            height: playSize,
            zIndex: 20,
          }}
        >
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: -4 * u,
              top: -4 * u,
              width: playSize + 8 * u,
              height: playSize + 8 * u,
              borderRadius: (playSize + 8 * u) / 2,
              borderWidth: 1,
              borderColor: pal.playRing,
              opacity: 0.9,
            }}
          />
          {isDaily && !heartbeat ? (
            <TouchableOpacity
              activeOpacity={0.72}
              onPress={onPlayPress}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`播放${label}`}
              style={{
                width: playSize,
                height: playSize,
                alignItems: 'center',
                justifyContent: 'center',
                elevation: 5,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.42 : 0.24,
                shadowRadius: 10,
                shadowOffset: { width: 0, height: 6 },
              }}
            >
              {playBody}
            </TouchableOpacity>
          ) : (
            <View pointerEvents="none">{playBody}</View>
          )}
        </View>
      </TouchableOpacity>
    )
  }
)
