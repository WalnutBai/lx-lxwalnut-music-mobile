
import {
  clamp,
  clampNumber,
  hslToRgb,
  mixRgb,
  parseColor,
  rgbToHsl,
  toCssRgb,
  type Rgb,
} from '@/utils/color'

export interface BgTuneStop {
  color: string
  src?: string
  alpha: number
  pos: number
}

export interface BgTuneParams {
  enabled: boolean

  blur: number
  downsample: number
  imageScale: number
  imageOffsetY: number

  baseColor: string
  baseAlpha: number
  textureAlpha: number
  tintColor: string
  tintAlpha: number
  ambientColor: string
  ambientAlpha: number
  gradient: BgTuneStop[]
  noiseAlpha: number

  softOverlayColor: string
  softOverlayAlpha: number
}


const CANVAS_NEUTRAL_LIGHT = '#cadbd6'
const CANVAS_NEUTRAL_DARK = '#0c1116'
const SHIELD_DARK = '#05080c'
const SHIELD_WHITE_MIX = 0.22

const MIX_LIGHT = { base: 0.08, bGain: 0.22, bRef: 0.42, sGain: 0.16, sRef: 0.18, min: 0.06, max: 0.34 }
const MIX_DARK = { base: 0.22, bGain: 0.58, bRef: 0.34, sGain: 0.22, sRef: 0.20, min: 0.22, max: 0.62 }

const CANVAS_LIGHTNESS_LIGHT = { min: 0.58, max: 0.94 }
const CANVAS_LIGHTNESS_DARK = { min: 0.06, max: 0.55 }

export interface BgTunePalette {
  raw: Rgb | null
  canvas: Rgb | null
  shield: Rgb | null
}

export const EMPTY_PALETTE: BgTunePalette = { raw: null, canvas: null, shield: null }

export const deriveTunePalette = (
  coverHex: string | undefined,
  isLightTheme: boolean
): BgTunePalette => {
  if (!coverHex) return EMPTY_PALETTE
  const raw = parseColor(coverHex)
  if (raw.r === 255 && raw.g === 255 && raw.b === 255) return EMPTY_PALETTE

  const { h, s, l } = rgbToHsl(raw)
  const mix = isLightTheme ? MIX_LIGHT : MIX_DARK
  const factor = clamp(
    mix.base + mix.bGain * (l - mix.bRef) + mix.sGain * (mix.sRef - s),
    mix.min,
    mix.max
  )
  const neutral = parseColor(isLightTheme ? CANVAS_NEUTRAL_LIGHT : CANVAS_NEUTRAL_DARK)
  const mixed = mixRgb(raw, neutral, factor)
  const guard = isLightTheme ? CANVAS_LIGHTNESS_LIGHT : CANVAS_LIGHTNESS_DARK
  const mixedHsl = rgbToHsl(mixed)
  const canvas = hslToRgb(h, mixedHsl.s, clamp(mixedHsl.l, guard.min, guard.max))
  const shield = isLightTheme
    ? mixRgb(canvas, parseColor('#ffffff'), SHIELD_WHITE_MIX)
    : parseColor(SHIELD_DARK)

  return { raw, canvas, shield }
}

export const resolveTuneColor = (
  token: string,
  palette: BgTunePalette,
  fallbackCss: string
): string => {
  const key = (token || '').trim().toLowerCase()
  if (key === 'raw') return palette.raw ? toCssRgb(palette.raw) : fallbackCss
  if (key === 'auto') return palette.canvas ? toCssRgb(palette.canvas) : fallbackCss
  if (key === 'shield') return palette.shield ? toCssRgb(palette.shield) : fallbackCss
  if (key === 'bg') return fallbackCss
  return token
}

export const stopBaseColor = (stop: BgTuneStop): string => stop.src ?? stop.color

export const applyCoverToStops = (
  stops: BgTuneStop[],
  rendered: readonly string[]
): BgTuneStop[] => {
  let changed = false
  const next = stops.map((stop, index) => {
    const color = rendered[index]
    if (!color || color === stop.color) return stop
    changed = true
    return { ...stop, color, src: stop.src ?? stop.color }
  })
  return changed ? next : stops
}


export const ORIGINAL_TUNE: BgTuneParams = {
  enabled: true,
  blur: 20,
  downsample: 6,
  imageScale: 1.35,
  imageOffsetY: 10,
  baseColor: '#FFFFFF',
  baseAlpha: 1,
  textureAlpha: 1,
  tintColor: '#FFFFFF',
  tintAlpha: 0,
  ambientColor: '#FFFFFF',
  ambientAlpha: 0,
  gradient: [
    { color: '#B7B0C1', alpha: 0.01, pos: 0, src: '#B7B0C1' },
    { color: '#C9C2D1', alpha: 0.5, pos: 0.5, src: '#C9C2D1' },
    { color: '#F1EFF3', alpha: 0.85, pos: 0.75, src: '#F1EFF3' },
    { color: '#FAF9FB', alpha: 0.95, pos: 1, src: '#FAF9FB' },
  ],
  noiseAlpha: 0,
  softOverlayColor: 'bg',
  softOverlayAlpha: 0.16,
}

export const cloneOriginalTune = (): BgTuneParams => ({
  ...ORIGINAL_TUNE,
  gradient: ORIGINAL_TUNE.gradient.map((s) => ({ ...s })),
})

export const BG_TUNE_REV = 4

export const resolveBgTune = (
  stored: BgTuneParams | undefined | null,
  rev: unknown
): BgTuneParams => (stored && rev === BG_TUNE_REV ? stored : cloneOriginalTune())

export const REFERENCE_TUNE: BgTuneParams = {
  enabled: false,
  blur: 16,
  downsample: 6,
  imageScale: 1.16,
  imageOffsetY: 0,
  baseColor: 'auto',
  baseAlpha: 1,
  textureAlpha: 0.36,
  tintColor: 'auto',
  tintAlpha: 0.06,
  ambientColor: 'shield',
  ambientAlpha: 0.03,
  gradient: [
    { color: 'raw', alpha: 0.0748, pos: 0 },
    { color: 'raw', alpha: 0.34, pos: 0.34 },
    { color: 'auto', alpha: 0.42, pos: 0.78 },
    { color: 'auto', alpha: 1, pos: 1 },
  ],
  noiseAlpha: 0.016,
  softOverlayColor: '#FFFFFF',
  softOverlayAlpha: 0,
}

export const cloneReferenceTune = (): BgTuneParams => ({
  ...REFERENCE_TUNE,
  gradient: REFERENCE_TUNE.gradient.map((s) => ({ ...s })),
})


const normalizeStop = (raw: unknown, fallback: BgTuneStop): BgTuneStop => {
  if (raw == null || typeof raw !== 'object') return { ...fallback }
  const o = raw as Partial<BgTuneStop>
  const stop: BgTuneStop = {
    color: typeof o.color === 'string' && o.color.trim() ? o.color.trim() : fallback.color,
    alpha: clampNumber(o.alpha, 0, 1, fallback.alpha),
    pos: clampNumber(o.pos, 0, 1, fallback.pos),
  }
  if (typeof o.src === 'string' && o.src.trim()) stop.src = o.src.trim()
  return stop
}

export const MIN_STOPS = 2
export const MAX_STOPS = 12

const evenPos = (index: number, total: number) => (total <= 1 ? 0 : index / (total - 1))

const normalizeStops = (raw: unknown, fallback: BgTuneStop[]): BgTuneStop[] => {
  if (!Array.isArray(raw)) return fallback.map((s) => ({ ...s }))
  if (raw.length === fallback.length) {
    return fallback.map((f, i) => normalizeStop(raw[i], f))
  }
  if (raw.length < MIN_STOPS) return fallback.map((s) => ({ ...s }))

  const list = raw.slice(0, MAX_STOPS)
  const stops = list.map((item, i) =>
    normalizeStop(item, { color: 'auto', alpha: 0.3, pos: evenPos(i, list.length) })
  )
  if (!stops.every((s, i) => i === 0 || s.pos >= stops[i - 1].pos)) {
    return stops.map((s, i) => ({ ...s, pos: evenPos(i, stops.length) }))
  }
  return stops
}

const normalizeColorToken = (raw: unknown, fallback: string): string =>
  typeof raw === 'string' && raw.trim() ? raw.trim() : fallback

export const normalizeBgTune = (raw: unknown): BgTuneParams => {
  const d = ORIGINAL_TUNE
  if (raw == null || typeof raw !== 'object') return cloneOriginalTune()
  const o = raw as Partial<BgTuneParams>
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : d.enabled,
    blur: clampNumber(o.blur, 0, 100, d.blur),
    downsample: clampNumber(o.downsample, 1, 16, d.downsample),
    imageScale: clampNumber(o.imageScale, 1, 3, d.imageScale),
    imageOffsetY: clampNumber(o.imageOffsetY, -400, 400, d.imageOffsetY),
    baseColor: normalizeColorToken(o.baseColor, d.baseColor),
    baseAlpha: clampNumber(o.baseAlpha, 0, 1, d.baseAlpha),
    textureAlpha: clampNumber(o.textureAlpha, 0, 1, d.textureAlpha),
    tintColor: normalizeColorToken(o.tintColor, d.tintColor),
    tintAlpha: clampNumber(o.tintAlpha, 0, 1, d.tintAlpha),
    ambientColor: normalizeColorToken(o.ambientColor, d.ambientColor),
    ambientAlpha: clampNumber(o.ambientAlpha, 0, 1, d.ambientAlpha),
    gradient: normalizeStops(o.gradient, d.gradient),
    noiseAlpha: clampNumber(o.noiseAlpha, 0, 1, d.noiseAlpha),
    softOverlayColor: normalizeColorToken(o.softOverlayColor, d.softOverlayColor),
    softOverlayAlpha: clampNumber(o.softOverlayAlpha, 0, 1, d.softOverlayAlpha),
  }
}

export const isSameBgTune = (a: BgTuneParams, b: BgTuneParams) =>
  JSON.stringify(a) === JSON.stringify(b)

export const formatBgTune = (tune: BgTuneParams): string => JSON.stringify(tune, null, 2)

export const parseBgTune = (text: string): BgTuneParams => {
  const source = text
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (!source) throw new Error('empty bgTune clipboard')

  let parsed: unknown
  try {
    parsed = JSON.parse(source)
  } catch {
    try {
      parsed = JSON.parse(`{${source.replace(/,\s*$/, '')}}`)
    } catch {
      throw new Error('invalid bgTune JSON')
    }
  }

  if (Array.isArray(parsed)) {
    parsed = { gradient: parsed }
  }
  if (parsed == null || typeof parsed !== 'object') {
    throw new Error('bgTune JSON must be an object')
  }

  const object = parsed as Record<string, unknown>
  const candidate = object['playDetail.bgTune']
  const raw = candidate && typeof candidate === 'object' && !Array.isArray(candidate) ? candidate : object
  const knownKeys = [
    'enabled',
    'blur',
    'downsample',
    'imageScale',
    'imageOffsetY',
    'baseColor',
    'baseAlpha',
    'textureAlpha',
    'tintColor',
    'tintAlpha',
    'ambientColor',
    'ambientAlpha',
    'gradient',
    'noiseAlpha',
    'softOverlayColor',
    'softOverlayAlpha',
  ]
  if (!knownKeys.some((key) => key in raw)) throw new Error('not a bgTune configuration')

  return normalizeBgTune(raw)
}


export type BgTuneGradientKey = 'gradient'

export const getStopBounds = (stops: BgTuneStop[], index: number): { min: number, max: number } => {
  const min = index === 0 ? 0 : stops[index - 1].pos
  const max = index === stops.length - 1 ? 1 : stops[index + 1].pos
  return { min, max }
}

export const moveStop = (stops: BgTuneStop[], index: number, nextPos: number): BgTuneStop[] => {
  const { min, max } = getStopBounds(stops, index)
  const pos = clamp(nextPos, min, max)
  return stops.map((s, i) => (i === index ? { ...s, pos } : s))
}

export const moveInterval = (
  stops: BgTuneStop[],
  index: number,
  delta: number
): BgTuneStop[] => {
  if (index < 0 || index + 1 >= stops.length) return stops
  const leftBound = index === 0 ? 0 : stops[index - 1].pos
  const rightBound = index + 2 >= stops.length ? 1 : stops[index + 2].pos
  const start = stops[index].pos
  const end = stops[index + 1].pos
  const clampedDelta = clamp(delta, leftBound - start, rightBound - end)
  return stops.map((s, i) =>
    i === index || i === index + 1 ? { ...s, pos: clamp(s.pos + clampedDelta, 0, 1) } : s
  )
}


export const largestGapIndex = (stops: BgTuneStop[]): number => {
  let best = 0
  let bestGap = -1
  for (let i = 0; i + 1 < stops.length; i++) {
    const gap = stops[i + 1].pos - stops[i].pos
    if (gap > bestGap) {
      bestGap = gap
      best = i
    }
  }
  return best
}

export const addStop = (stops: BgTuneStop[], interval?: number): BgTuneStop[] => {
  if (stops.length >= MAX_STOPS) return stops
  if (stops.length < MIN_STOPS) return stops
  const index =
    interval == null
      ? largestGapIndex(stops)
      : clamp(Math.round(interval), 0, stops.length - 2)
  const left = stops[index]
  const right = stops[index + 1]
  const next = stops.slice()
  next.splice(index + 1, 0, {
    color: left.color,
    alpha: (left.alpha + right.alpha) / 2,
    pos: (left.pos + right.pos) / 2,
  })
  return next
}

export const removeStop = (stops: BgTuneStop[], index: number): BgTuneStop[] => {
  if (stops.length <= MIN_STOPS) return stops
  if (index < 0 || index >= stops.length) return stops
  return stops.filter((_s, i) => i !== index)
}


export const PAGE_BASE_TINT_RATIO = 0.08

export const tintPageBase = (
  baseColor: string,
  coverColor: string | undefined,
  ratio: number = PAGE_BASE_TINT_RATIO
): string => {
  if (!coverColor || ratio <= 0) return baseColor
  return toCssRgb(mixRgb(parseColor(baseColor), parseColor(coverColor), Math.min(ratio, 1)))
}

export const collapseTuneIntoEndColor = (
  main: readonly (readonly [string, number])[],
  offsets: readonly number[],
  endColor: string | undefined
): { stops: readonly (readonly [string, number])[], offsets: readonly number[] } | null => {
  if (!endColor) return null
  const total = Math.min(main.length, offsets.length)
  if (total < MIN_STOPS) return null

  const head = main.slice(0, total - 1)
  const headOffsets = offsets.slice(0, total - 1)
  const previousPos = headOffsets[headOffsets.length - 1] ?? 0
  const [previousColor, previousAlpha] = head[head.length - 1] ?? [endColor, 1]

  const remaining = 1 - previousPos
  if (remaining <= 0.02) {
    return {
      stops: [...head, [endColor, 1]] as readonly (readonly [string, number])[],
      offsets: [...headOffsets, 1] as readonly number[],
    }
  }

  const previousRgb = parseColor(previousColor)
  const endRgb = parseColor(endColor)
  const mixWithEnd = (factor: number) => toCssRgb(mixRgb(previousRgb, endRgb, factor))
  const alphaAt = (factor: number) => previousAlpha + (1 - previousAlpha) * factor
  const at = (fraction: number) => previousPos + remaining * fraction

  return {
    stops: [
      ...head,
      [mixWithEnd(0.3), alphaAt(0.3)],
      [mixWithEnd(0.58), alphaAt(0.58)],
      [mixWithEnd(0.82), alphaAt(0.82)],
      [endColor, 1],
      [endColor, 1],
    ] as readonly (readonly [string, number])[],
    offsets: [...headOffsets, at(0.22), at(0.46), at(0.7), at(0.92), 1] as readonly number[],
  }
}
