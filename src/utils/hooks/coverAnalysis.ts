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
// 解码主路径：Skia（原生 libjpeg/libpng）解码 + 缩放到 128²，JS 线程只接收 64KB
// 像素，不阻塞。此前 jpeg-js 在 JS 线程全图解码大封面曾造成 2s+ 同步卡死
// （剖析证据：quantizeAndInverse / decodeHuffman 热点）。
// 回退路径：Skia 失败（下载/解码/读像素）时才走旧的整图下载 + JS 解码，
// 多花时间但保证功能可用。
// 取色仍走 @vibrant/quantizer-mmcq + 原 APK 同口径评分，结果不变。
import './polyfillBuffer'
import { decode as decodeJpeg } from 'jpeg-js'
import { decode as decodePng, toRGBA8 } from 'upng-js'
import { MMCQ } from '@vibrant/quantizer-mmcq'
import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia'
import { defaultHeaders } from '@/components/common/Image'

export type DecodedImage = { data: Uint8Array; width: number; height: number }

export interface CoverAnalysisDiagnostics {
  /** 实际发起分析的 URL */
  requestedUrl: string
  /** fetch 最终跟随重定向后的 URL；RN 未提供时与 requestedUrl 相同 */
  resolvedUrl: string
  /** 响应体字节数；仅 JS 回退路径可统计 */
  byteLength?: number
  /** 响应体的轻量 hash；仅 JS 回退路径可统计 */
  contentHash?: string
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

// 取色只需要 ~128px 样本；解码与缩放都在原生侧完成，JS 只拿结果像素。
const ANALYSIS_SAMPLE_PX = 128

/**
 * 拉字节 + Skia 原生解码，缩放到 ANALYSIS_SAMPLE_PX²，输出 Unpremul RGBA。
 * jpeg-js 全图解码是 JS 线程卡死的真凶，此函数是主路径，失败返回 null
 * 由调用方回落到 JS 全图解码（多花时间，不丢功能）。
 *
 * ⚠️ 为什么不是一句 `Skia.Data.fromURI`：那个 API 只收 uri、**不收请求头**
 * （`@shopify/react-native-skia` 的 `DataFactory.fromURI(uri: string): Promise<SkData>`），
 * 而网易云 / QQ 等封面 CDN 普遍要 Referer / UA 才给图 —— 无头请求会拿到 403 或空数据，
 * 取色于是**静默失败**：`buildTintStops` 收到 undefined 直接返回 null，主渐变回落字面色板，
 * 画面与「取色关闭」逐像素相同（用户的观感就是「开了跟没开一样」）。
 * 所以口径改成「先带头拉字节，再交 Skia 解码」：
 *   ① http(s)：`fetch` 带 `defaultHeaders` 拉字节 → `Skia.Data.fromBytes` —— 保住原生解码
 *      （jpeg-js 全图解码是 JS 线程卡死的真凶），又能带上请求头；
 *   ② `file://` / `content://`：本地图没有请求头问题，直连 `fromURI`；
 *   ③ ① 没拿到数据再试一次 `fromURI`，仍失败才 return null，交给外层整图下载 + JS 解码兜底。
 */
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
        // 网络异常：落到下面的 fromURI 再试一次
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
 * HSL 色相（0–360）。与 `getHslSaturation` 同一套阈值口径；饱和度为 0 时返回 0
 * （调用方不应对无色相的色块做色相聚合）。
 */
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

/**
 * 参考 APK 不让大面积的黑边、白底或灰色占位块仅凭人口夺走主色。
 * 这里保留同样的软惩罚（0.26），不硬编码排除中性色，以免纯黑/纯白专辑封面失去可用主色。
 *
 * `populationOverride`：色相聚合后以「家族总人口」参与人口权重（见 analyzeBytes），
 * 其余评分口径不变。
 */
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
  image: DecodedImage,
  diagnosticsBase: Pick<CoverAnalysisDiagnostics, 'requestedUrl' | 'resolvedUrl'> &
    Pick<CoverAnalysisDiagnostics, 'byteLength' | 'contentHash'>
): CoverAnalysis {
  const { data, width, height } = image
  const fallbackIcon = averageYiq(data) < 150 ? '#fff' : '#000'
  const diagnostics = { ...diagnosticsBase }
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
    let bestHexPopulation = 0
    let bestIcon: Swatch | null = null

    // 主题色家族聚合 —— 2026-09-20 真机实测（《轻淅 La vaguelette》封面）发现：
    // MMCQ 经常把同一主题色拆成多个小簇（蓝紫主题色被拆成 3-5 个簇，单簇人口被摊薄、
    // 单簇评分压不过别人），而大面积底色/肤色往往整簇保留，仅凭 log10 人口权重抢走主色，
    // 「封面主色」蒙版因此被染成与封面观感完全不符的灰调。
    // 按「色相 ±15°」把色块聚合成家族、以家族总人口参与评分；家族代表色块取家族内
    // 人口最大的单簇。评分公式（scoreSwatch）本身不动 —— 单变量约束不破。
    // 低饱和（< 0.1）色块色相不稳定（灰底的「色相」是噪声），不参与聚合、各自成族。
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
      // 参考 APK 的 `pickPaletteColor` 对基础色块的 roleWeight 为 1，
      // 再按 getSwatchScore 排序；这能避免黑色背景仅凭面积压过黄色主体。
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
      // 主路径：Skia 原生解码 + 缩放，JS 线程只收 128² RGBA，不阻塞交互。
      const image = await decodeCoverDownscaled(picUrl)
      if (image) {
        const result = analyzeBytes(image, {
          requestedUrl: picUrl,
          resolvedUrl: picUrl,
        })
        cache.set(picUrl, result)
        return result
      }
      // 回退：Skia 不可用/失败时沿用整图下载 + JS 解码，慢但不丢功能。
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
