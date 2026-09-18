/**
 * 颜色原语 —— 从 `GradientBackground.tsx` 里抽出来的共享实现。
 *
 * 抽出来的原因：蒙版的「参考实现口径」和「参数调试面板」两边都要用同一套
 * `mix / hsl / 解析`，各写一份迟早会漂移（之前手抄公式已经踩过一次坑）。
 * 这里只做纯计算，不依赖任何 RN / 主题模块，方便单独跑脚本校验。
 */

export interface Rgb {
  r: number
  g: number
  b: number
}

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max)

/**
 * 解析 `#rgb` / `#rrggbb` / `rgb()` / `rgba()`。
 * ⚠️ 解析失败会兜底返回**纯白**（沿用原实现的行为，调用方靠「是不是纯白」判断取色失败）。
 */
export const parseColor = (color: string): Rgb => {
  const trimmed = color.trim()
  if (trimmed.startsWith('#')) {
    let hex = trimmed.slice(1)
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('')
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16)
      const g = parseInt(hex.slice(2, 4), 16)
      const b = parseInt(hex.slice(4, 6), 16)
      if (![r, g, b].some(Number.isNaN)) return { r, g, b }
    }
  }
  const match = trimmed.match(/rgba?\(([^)]+)\)/)
  if (match) {
    const parts = match[1].split(',').map((part) => parseFloat(part))
    if (parts.length >= 3 && !parts.slice(0, 3).some(Number.isNaN)) {
      return { r: parts[0], g: parts[1], b: parts[2] }
    }
  }
  return { r: 255, g: 255, b: 255 }
}

export const toCssRgb = ({ r, g, b }: Rgb) =>
  `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`

export const toCssRgba = ({ r, g, b }: Rgb, alpha: number) =>
  `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`

export const toHex = ({ r, g, b }: Rgb) =>
  `#${[r, g, b]
    .map((channel) => Math.round(clamp(channel, 0, 255)).toString(16).padStart(2, '0'))
    .join('')}`

export const luminance = ({ r, g, b }: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

export const rgbToHsl = ({ r, g, b }: Rgb): { h: number, s: number, l: number } => {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const delta = max - min
  if (delta === 0) return { h: 0, s: 0, l }
  const s = delta / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === rn) h = ((gn - bn) / delta) % 6
  else if (max === gn) h = (bn - rn) / delta + 2
  else h = (rn - gn) / delta + 4
  h *= 60
  if (h < 0) h += 360
  return { h, s, l }
}

export const hslToRgb = (h: number, s: number, l: number): Rgb => {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = (((h % 360) + 360) % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let rgb: [number, number, number]
  if (hp < 1) rgb = [c, x, 0]
  else if (hp < 2) rgb = [x, c, 0]
  else if (hp < 3) rgb = [0, c, x]
  else if (hp < 4) rgb = [0, x, c]
  else if (hp < 5) rgb = [x, 0, c]
  else rgb = [c, 0, x]
  const m = l - c / 2
  return { r: (rgb[0] + m) * 255, g: (rgb[1] + m) * 255, b: (rgb[2] + m) * 255 }
}

/** 线性混合：factor=0 取 from，factor=1 取 to（会自动夹到 0–1） */
export const mixRgb = (from: Rgb, to: Rgb, factor: number): Rgb => {
  const f = clamp(factor, 0, 1)
  return {
    r: from.r + (to.r - from.r) * f,
    g: from.g + (to.g - from.g) * f,
    b: from.b + (to.b - from.b) * f,
  }
}

/** 数值解析：非有限值返回 fallback（参数面板的手输值全靠它兜底） */
export const toNumber = (value: unknown, fallback: number): number => {
  const n = typeof value === 'number' ? value : parseFloat(String(value))
  return Number.isFinite(n) ? n : fallback
}

/** 把数值夹到区间，输入非法时返回 fallback（参数面板用） */
export const clampNumber = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = toNumber(value, fallback)
  return clamp(n, min, max)
}
