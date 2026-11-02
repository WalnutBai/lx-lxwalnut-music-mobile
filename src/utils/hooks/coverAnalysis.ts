//
//
//
import './polyfillBuffer'
import { decode as decodeJpeg } from 'jpeg-js'
import { decode as decodePng, toRGBA8 } from 'upng-js'
import { MMCQ } from '@vibrant/quantizer-mmcq'
import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia'
import { defaultHeaders } from '@/components/common/Image'

export type DecodedImage = { data: Uint8Array; width: number; height: number }

export interface CoverAnalysisDiagnostics {
  requestedUrl: string
  resolvedUrl: string
  byteLength?: number
  contentHash?: string
  dominantRgb?: readonly [number, number, number]
  dominantPopulation?: number
  dominantScore?: number
  source: 'mmcq' | 'fallback'
}

export interface CoverAnalysis {
  dominantColor?: string
  iconColor: string
  diagnostics: CoverAnalysisDiagnostics
}

const JPEG_MAGIC = [0xff, 0xd8, 0xff]
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47]

function isMagic(bytes: Uint8Array, magic: number[]): boolean {
  if (bytes.length < magic.length) return false
  for (let i = 0; i < magic.length; i++) {
    if (bytes[i] !== magic[i]) return false
  }
  return true
}

export function decodeImage(bytes: Uint8Array): DecodedImage {
  if (isMagic(bytes, PNG_MAGIC)) {
    const png = decodePng(bytes)
    const frames = toRGBA8(png)
    return { data: new Uint8Array(frames[0]), width: png.width, height: png.height }
  }
  const out = decodeJpeg(bytes, { useTArray: true, formatAsRGBA: true })
  return { data: out.data as Uint8Array, width: out.width, height: out.height }
}

const ANALYSIS_SAMPLE_PX = 128

async function decodeCoverDownscaled(picUrl: string): Promise<DecodedImage | null> {
  try {
    const isRemote = picUrl.startsWith('http://') || picUrl.startsWith('https://')
    let data: Awaited<ReturnType<typeof Skia.Data.fromURI>> | null = null
    if (isRemote) {
      try {
        const res = await fetch(picUrl, { headers: defaultHeaders })
        if (res.ok) {
          const bytes = new Uint8Array(await res.arrayBuffer())
          if (bytes.length > 0) data = Skia.Data.fromBytes(bytes)
        }
      } catch {
      }
    }
    if (!data) {
      try {
        data = await Skia.Data.fromURI(picUrl)
      } catch {
        return null
      }
    }
    if (!data) return null
    const image = Skia.Image.MakeImageFromEncoded(data)
    if (!image) return null
    const size = ANALYSIS_SAMPLE_PX
    const surface = Skia.Surface.MakeOffscreen(size, size)
    if (!surface) return null
    surface.getCanvas().drawImageRect(
      image,
      Skia.XYWHRect(0, 0, image.width(), image.height()),
      Skia.XYWHRect(0, 0, size, size),
      Skia.Paint()
    )
    const snapshot = surface.makeImageSnapshot()
    const pixels = snapshot.readPixels(0, 0, {
      width: size,
      height: size,
      colorType: ColorType.RGBA_8888,
      alphaType: AlphaType.Unpremul,
    })
    if (!pixels || pixels instanceof Float32Array) return null
    return { data: new Uint8Array(pixels), width: size, height: size }
  } catch {
    return null
  }
}

function averageYiq(data: Uint8Array): number {
  let sum = 0
  let n = 0
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    sum += (r * 299 + g * 587 + b * 114) / 1000
    n++
  }
  return n > 0 ? sum / n : 255
}

interface Swatch {
  population: number
  hex?: string
  bodyTextColor?: string
  rgb?: readonly [number, number, number]
  r?: number
  g?: number
  b?: number
}

function parseHexRgb(hex?: string): [number, number, number] | undefined {
  const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '')
  if (!match) return undefined
  return [
    Number.parseInt(match[1], 16),
    Number.parseInt(match[2], 16),
    Number.parseInt(match[3], 16),
  ]
}

function getSwatchRgb(swatch: Swatch): [number, number, number] | undefined {
  if (swatch.rgb && swatch.rgb.length >= 3) {
    return [swatch.rgb[0], swatch.rgb[1], swatch.rgb[2]]
  }
  if ([swatch.r, swatch.g, swatch.b].every((value) => typeof value === 'number')) {
    return [swatch.r as number, swatch.g as number, swatch.b as number]
  }
  return parseHexRgb(swatch.hex)
}

function getRelativeLuminance(rgb: [number, number, number]): number {
  const normalize = (value: number): number => {
    const channel = Math.max(0, Math.min(255, value)) / 255
    return channel <= 0.03928
      ? channel / 12.92
      : Math.pow((channel + 0.055) / 1.055, 2.4)
  }
  return normalize(rgb[0]) * 0.2126 + normalize(rgb[1]) * 0.7152 + normalize(rgb[2]) * 0.0722
}

function getHslSaturation(rgb: [number, number, number]): number {
  const r = Math.max(0, Math.min(255, rgb[0])) / 255
  const g = Math.max(0, Math.min(255, rgb[1])) / 255
  const b = Math.max(0, Math.min(255, rgb[2])) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max === min) return 0
  const lightness = (max + min) / 2
  const delta = max - min
  return lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min)
}

function getHslHue(rgb: [number, number, number]): number {
  const r = Math.max(0, Math.min(255, rgb[0])) / 255
  const g = Math.max(0, Math.min(255, rgb[1])) / 255
  const b = Math.max(0, Math.min(255, rgb[2])) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max === min) return 0
  const delta = max - min
  let hue: number
  if (max === r) hue = (g - b) / delta + (g < b ? 6 : 0)
  else if (max === g) hue = (b - r) / delta + 2
  else hue = (r - g) / delta + 4
  return hue * 60
}

function scoreSwatch(swatch: Swatch, populationOverride?: number): number {
  const rawPopulation = populationOverride ?? swatch.population
  const population = Number.isFinite(rawPopulation) ? rawPopulation : 0
  const rgb = getSwatchRgb(swatch)
  if (population <= 0 || !rgb) return -1

  const luminance = getRelativeLuminance(rgb)
  const saturation = getHslSaturation(rgb)
  const isExtremeNeutral =
    saturation < 0.12 && (luminance > 0.82 || luminance < 0.045)

  const populationWeight = Math.log10(population + 10)
  const saturationWeight = Math.max(0.18, Math.min(1, saturation * 1.35))
  const luminanceWeight = Math.max(0.24, Math.min(1, 1 - Math.abs(luminance - 0.42) * 0.72))
  const neutralWeight = isExtremeNeutral ? 0.26 : 1

  return neutralWeight * populationWeight * saturationWeight * luminanceWeight
}

function hashBytes(bytes: Uint8Array): string {
  let hash = 2166136261
  for (let index = 0; index < bytes.length; index++) {
    hash ^= bytes[index]
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function analyzeBytes(
  image: DecodedImage,
  diagnosticsBase: Pick<CoverAnalysisDiagnostics, 'requestedUrl' | 'resolvedUrl'> &
    Pick<CoverAnalysisDiagnostics, 'byteLength' | 'contentHash'>
): CoverAnalysis {
  const { data, width, height } = image
  const fallbackIcon = averageYiq(data) < 150 ? '#fff' : '#000'
  const diagnostics = { ...diagnosticsBase }
  try {
    const step = Math.max(1, Math.floor(Math.max(width, height) / 120))
    const sampled = new Uint8ClampedArray(
      Math.ceil(width / step) * Math.ceil(height / step) * 4
    )
    let o = 0
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const i = (y * width + x) * 4
        sampled[o++] = data[i]
        sampled[o++] = data[i + 1]
        sampled[o++] = data[i + 2]
        sampled[o++] = data[i + 3]
      }
    }
    const swatches = MMCQ(sampled, { colorCount: 64 }) as Swatch[]
    let bestHex: Swatch | null = null
    let bestHexScore = -1
    let bestHexPopulation = 0
    let bestIcon: Swatch | null = null

    interface HueFamily {
      hue: number
      population: number
      head: Swatch
    }
    const families: HueFamily[] = []
    const HUE_FAMILY_WINDOW = 15
    for (const swatch of swatches) {
      if (!swatch || !swatch.hex) continue
      const rgb = getSwatchRgb(swatch)
      if (!rgb || !(swatch.population > 0)) continue
      const saturation = getHslSaturation(rgb)
      if (saturation >= 0.1) {
        const hue = getHslHue(rgb)
        const family = families.find((f) => {
          if (f.hue < 0) return false
          const delta = Math.abs(f.hue - hue)
          return Math.min(delta, 360 - delta) <= HUE_FAMILY_WINDOW
        })
        if (family) {
          family.population += swatch.population
          if (swatch.population > family.head.population) family.head = swatch
          continue
        }
        families.push({ hue, population: swatch.population, head: swatch })
        continue
      }
      families.push({ hue: -1, population: swatch.population, head: swatch })
    }
    for (const family of families) {
      const score = scoreSwatch(family.head, family.population)
      if (
        score > bestHexScore ||
        (score === bestHexScore && family.population > bestHexPopulation)
      ) {
        bestHex = family.head
        bestHexScore = score
        bestHexPopulation = family.population
      }
    }

    for (const swatch of swatches) {
      if (!swatch) continue
      if (swatch.bodyTextColor && (!bestIcon || swatch.population > bestIcon.population)) {
        bestIcon = swatch
      }
    }
    const dominantRgb = bestHex ? getSwatchRgb(bestHex) : undefined
    return {
      dominantColor: bestHex?.hex,
      iconColor: bestIcon?.bodyTextColor ?? fallbackIcon,
      diagnostics: {
        ...diagnostics,
        dominantRgb,
        dominantPopulation: bestHex?.population,
        dominantScore: bestHexScore >= 0 ? bestHexScore : undefined,
        source: bestHex?.hex ? 'mmcq' : 'fallback',
      },
    }
  } catch {
    return {
      iconColor: fallbackIcon,
      diagnostics: { ...diagnostics, source: 'fallback' },
    }
  }
}

const cache = new Map<string, CoverAnalysis>()
const inflight = new Map<string, Promise<CoverAnalysis | undefined>>()

export function getCachedCoverAnalysis(picUrl?: string | null): CoverAnalysis | undefined {
  return picUrl ? cache.get(picUrl) : undefined
}

export function analyzeCover(picUrl: string): Promise<CoverAnalysis | undefined> {
  const done = cache.get(picUrl)
  if (done) return Promise.resolve(done)
  const running = inflight.get(picUrl)
  if (running) return running
  const task = (async () => {
    try {
      const image = await decodeCoverDownscaled(picUrl)
      if (image) {
        const result = analyzeBytes(image, {
          requestedUrl: picUrl,
          resolvedUrl: picUrl,
        })
        cache.set(picUrl, result)
        return result
      }
      const res = await fetch(picUrl, { headers: defaultHeaders })
      if (!res.ok) {
        return undefined
      }
      const bytes = new Uint8Array(await res.arrayBuffer())
      const result = analyzeBytes(decodeImage(bytes), {
        requestedUrl: picUrl,
        resolvedUrl: typeof res.url === 'string' && res.url ? res.url : picUrl,
        byteLength: bytes.byteLength,
        contentHash: hashBytes(bytes),
      })
      cache.set(picUrl, result)
      return result
    } catch (error) {
      return undefined
    } finally {
      inflight.delete(picUrl)
    }
  })()
  inflight.set(picUrl, task)
  return task
}
