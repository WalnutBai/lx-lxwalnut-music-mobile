// 封面分析：**一次**下载 + **一次**解码，同时产出「主色 hex」与「反色文字色」。
//
// 为什么合到一个模块：`useCoverLuminance`（播放详情顶部控件反色）与 `useCoverPalette`
// （背景蒙版按封面色相着色）盯的是同一张封面，而两者共享同一次 MMCQ 量化结果。
// 主色使用「人口 + 饱和度 + 感知亮度」评分，反色文字仍按人口最大的自然色块决定。
// 各写一份的代价是封面被下载两遍、解码两遍，而 jpeg-js 是纯 JS 解码，正是这条链上最贵的一步。
//
// 缓存只存**派生结果**（两个短字符串），绝不存解码后的 RGBA —— 一张 1000×1000 的封面解码后
// 是 4MB，按 URL 缓存会直接把内存吃满。解码只发生在 in-flight 的 promise 内部，结束后即可回收。
//
// 解码：JPEG 走 jpeg-js（纯 JS），PNG 走 upng-js（纯 JS，无 Node `stream` 依赖），
// 二者都可直接在 RN/Metro 打包，规避 pngjs 需要 Node `stream` 模块而无法打包的问题。
import './polyfillBuffer'
import { decode as decodeJpeg } from 'jpeg-js'
import { decode as decodePng, toRGBA8 } from 'upng-js'
import { MMCQ } from '@vibrant/quantizer-mmcq'
import { defaultHeaders } from '@/components/common/Image'

export type DecodedImage = { data: Uint8Array; width: number; height: number }

export interface CoverAnalysisDiagnostics {
  /** 实际发起分析的 URL */
  requestedUrl: string
  /** fetch 最终跟随重定向后的 URL；RN 未提供时与 requestedUrl 相同 */
  resolvedUrl: string
  /** 响应体字节数，用于识别同 URL 返回内容是否发生变化 */
  byteLength: number
  /** 响应体的轻量 hash，不保存图片内容 */
  contentHash: string
  /** 被评分选中的 MMCQ 色块信息 */
  dominantRgb?: readonly [number, number, number]
  dominantPopulation?: number
  dominantScore?: number
  /** mmcq = 正常量化；fallback = 量化异常/未选出色块 */
  source: 'mmcq' | 'fallback'
}

export interface CoverAnalysis {
  /**
   * 视觉主色的 hex；不是简单取 population 最大值。
   * 量化失败 / 没有可评分色块时为 undefined，调用方再回落到内置色板。
   */
  dominantColor?: string
  /**
   * 占比最大自然色块的 bodyTextColor（YIQ<150 → 白字）；量化失败时回落到整图平均亮度反色。
   * 恒有值 —— 顶部控件反色必须拿到一个可读颜色。
   */
  iconColor: string
  /** 仅用于诊断日志，不参与渲染计算 */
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
  // 默认按 JPEG 解码（含 FF D8 FF 以及其它无法识别的兜底）。
  const out = decodeJpeg(bytes, { useTArray: true, formatAsRGBA: true })
  return { data: out.data as Uint8Array, width: out.width, height: out.height }
}

// 平均 YIQ 兜底：整图偏暗 -> 白字，偏亮 -> 黑字。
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

/**
 * 与参考 APK 的 palette 评分保持同一口径：sRGB 线性化后的相对亮度。
 * 参考实现中的 `getLuminance` 最终调用了 `getRgbLuminance`。
 */
function getRelativeLuminance(rgb: [number, number, number]): number {
  const normalize = (value: number): number => {
    const channel = Math.max(0, Math.min(255, value)) / 255
    return channel <= 0.03928
      ? channel / 12.92
      : Math.pow((channel + 0.055) / 1.055, 2.4)
  }
  return normalize(rgb[0]) * 0.2126 + normalize(rgb[1]) * 0.7152 + normalize(rgb[2]) * 0.0722
}

/**
 * HSL 饱和度，阈值和计算方式对应参考 APK 的 `getSaturation`。
 */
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

/**
 * 参考 APK 不让大面积的黑边、白底或灰色占位块仅凭人口夺走主色。
 * 这里保留同样的软惩罚（0.26），不硬编码排除中性色，以免纯黑/纯白专辑封面失去可用主色。
 */
function scoreSwatch(swatch: Swatch): number {
  const population = Number.isFinite(swatch.population) ? swatch.population : 0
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

/** 用 FNV-1a 记录响应体指纹，诊断时能区分「同 URL 实际返回了不同图片」。 */
function hashBytes(bytes: Uint8Array): string {
  let hash = 2166136261
  for (let index = 0; index < bytes.length; index++) {
    hash ^= bytes[index]
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * 从已解码的封面里同时取出两个派生值。
 *
 * 主色按参考 APK 的综合评分选择；iconColor 仍取人口最大的自然色块，
 * 保持顶部控件反色的原有行为。二者不共用「被选中的色块」，只是共用一次量化结果。
 */
function analyzeBytes(
  bytes: Uint8Array,
  diagnosticsBase: Pick<CoverAnalysisDiagnostics, 'requestedUrl' | 'resolvedUrl'>
): CoverAnalysis {
  const image = decodeImage(bytes)
  const { data, width, height } = image
  const fallbackIcon = averageYiq(data) < 150 ? '#fff' : '#000'
  const diagnostics = {
    ...diagnosticsBase,
    byteLength: bytes.byteLength,
    contentHash: hashBytes(bytes),
  }
  try {
    // 下采样到最长边 ~120px，兼顾速度与稳定。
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
    let bestIcon: Swatch | null = null
    for (const swatch of swatches) {
      if (!swatch) continue

      // 参考 APK 的 `pickPaletteColor` 对基础色块的 roleWeight 为 1，
      // 再按 getSwatchScore 排序；这能避免黑色背景仅凭面积压过黄色主体。
      const score = swatch.hex ? scoreSwatch(swatch) : -1
      if (
        swatch.hex &&
        (score > bestHexScore ||
          (score === bestHexScore &&
            (!bestHex || swatch.population > bestHex.population)))
      ) {
        bestHex = swatch
        bestHexScore = score
      }

      // 顶部图标仍沿用原来的「最大自然色块」口径，避免把主色修正扩大到无关行为。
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
    // 量化异常时只保证 iconColor 可用（平均亮度反色），主色留给调用方回落。
    return {
      iconColor: fallbackIcon,
      diagnostics: { ...diagnostics, source: 'fallback' },
    }
  }
}

const cache = new Map<string, CoverAnalysis>()
const inflight = new Map<string, Promise<CoverAnalysis | undefined>>()

/**
 * 同步读取已缓存的分析结果（未命中返回 undefined）。
 *
 * 给 hook 的 `useState` 初始化用：命中缓存时首帧就拿到正确颜色，
 * 不会先渲染一帧兜底色再切过去（顶部控件反色会表现为「闪一下主题色」）。
 */
export function getCachedCoverAnalysis(picUrl?: string | null): CoverAnalysis | undefined {
  return picUrl ? cache.get(picUrl) : undefined
}

/**
 * 分析封面，返回主色与反色文字色。
 *
 * 模块级缓存 + 在途去重：同一张封面被多个 hook 同时盯上时只会真正下载/解码一次。
 * 注意这里**不做 AbortController** —— 请求是多方共享的，任何一方卸载都不能掐掉它；
 * 请求完成后会落进 cache，用户切回上一首时反而直接命中。
 *
 * @returns 下载或解码失败时返回 undefined，两个调用方各自回落到自己的兜底值
 */
export function analyzeCover(picUrl: string): Promise<CoverAnalysis | undefined> {
  const done = cache.get(picUrl)
  if (done) return Promise.resolve(done)
  const running = inflight.get(picUrl)
  if (running) return running
  const task = (async () => {
    try {
      const res = await fetch(picUrl, { headers: defaultHeaders })
      if (!res.ok) {
        console.log('[COVER-ANALYSIS]', {
          requestedUrl: picUrl,
          resolvedUrl: typeof res.url === 'string' && res.url ? res.url : picUrl,
          source: 'http-failed',
          status: res.status,
        })
        return undefined
      }
      const bytes = new Uint8Array(await res.arrayBuffer())
      const result = analyzeBytes(bytes, {
        requestedUrl: picUrl,
        resolvedUrl: typeof res.url === 'string' && res.url ? res.url : picUrl,
      })
      cache.set(picUrl, result)
      console.log('[COVER-ANALYSIS]', {
        ...result.diagnostics,
        dominantColor: result.dominantColor ?? null,
        iconColor: result.iconColor,
      })
      return result
    } catch (error) {
      console.log('[COVER-ANALYSIS]', {
        requestedUrl: picUrl,
        source: 'fetch-or-decode-failed',
        reason: error instanceof Error ? error.message : String(error),
      })
      return undefined
    } finally {
      inflight.delete(picUrl)
    }
  })()
  inflight.set(picUrl, task)
  return task
}
