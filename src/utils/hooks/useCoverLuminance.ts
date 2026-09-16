// 封面亮度取色：用于播放详情页顶部控件跟随封面亮度反色。
// 封面亮 -> 深色图标（黑字）；封面暗 -> 浅色图标（白字）。
//
// 解码：JPEG 走 jpeg-js（纯 JS），PNG 走 upng-js（纯 JS，无 Node `stream` 依赖），
// 二者都可直接在 RN/Metro 打包，规避 pngjs 需要 Node `stream` 模块而无法打包的问题。
// 取色：直接调用 @vibrant/quantizer-mmcq 的 MMCQ 量化，取「占比最大的自然色块」的
// bodyTextColor（YIQ<150 -> 白字）。不取 node-vibrant 合成的 Vibrant 槽位——纯色/
// 低饱和封面会被合成成中灰，导致白封面算出白图标（叠白背景看不见）。
import './polyfillBuffer'
import { useEffect, useRef, useState } from 'react'
import { decode as decodeJpeg } from 'jpeg-js'
import { decode as decodePng, toRGBA8 } from 'upng-js'
import { MMCQ } from '@vibrant/quantizer-mmcq'
import { defaultHeaders } from '@/components/common/Image'

type DecodedImage = { data: Uint8Array; width: number; height: number }

const JPEG_MAGIC = [0xff, 0xd8, 0xff]
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47]

function isMagic(bytes: Uint8Array, magic: number[]): boolean {
  if (bytes.length < magic.length) return false
  for (let i = 0; i < magic.length; i++) {
    if (bytes[i] !== magic[i]) return false
  }
  return true
}

function decodeImage(bytes: Uint8Array): DecodedImage {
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

// 取占比最大的自然色块的 bodyTextColor（封面主色的反色文字色）。
function pickIconColor(image: DecodedImage): string {
  const { data, width, height } = image
  const fallback = (): string => (averageYiq(data) < 150 ? '#fff' : '#000')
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
    const swatches = MMCQ(sampled, { colorCount: 64 }) as Array<{
      population: number
      bodyTextColor: string
    }>
    let best: { population: number; bodyTextColor: string } | null = null
    for (const s of swatches) {
      if (!s || !s.bodyTextColor) continue
      if (!best || s.population > best.population) best = s
    }
    if (best) return best.bodyTextColor
  } catch {
    // 量化异常时回退平均亮度，保证始终给出可读颜色。
  }
  return fallback()
}

const luminanceCache = new Map<string, string>()

export default function useCoverLuminance(picUrl?: string | null): string | undefined {
  const [iconColor, setIconColor] = useState<string | undefined>(() =>
    picUrl ? luminanceCache.get(picUrl) : undefined
  )
  const reqIdRef = useRef(0)

  useEffect(() => {
    if (!picUrl) {
      setIconColor(undefined)
      return
    }
    const cached = luminanceCache.get(picUrl)
    if (cached) {
      setIconColor(cached)
      return
    }
    // 切歌未命中缓存先回退主题色，避免沿用旧封面反色造成短暂误配。
    setIconColor(undefined)
    const reqId = ++reqIdRef.current
    const controller = new AbortController()
    const run = async () => {
      try {
        const res = await fetch(picUrl, { headers: defaultHeaders, signal: controller.signal })
        if (!res.ok) return
        const bytes = new Uint8Array(await res.arrayBuffer())
        if (reqId !== reqIdRef.current) return
        const image = decodeImage(bytes)
        if (reqId !== reqIdRef.current) return
        const color = pickIconColor(image)
        luminanceCache.set(picUrl, color)
        if (reqId === reqIdRef.current) setIconColor(color)
      } catch {
        // 取色失败保持回退（undefined -> 调用方用主题色）。
      }
    }
    void run()
    return () => controller.abort()
  }, [picUrl])

  return iconColor
}
