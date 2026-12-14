export const hexAlpha = (hex: string, alpha: number): string => {
  const raw = String(hex || '').replace('#', '')
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : raw
  const value = parseInt(full, 16)
  if (Number.isNaN(value)) return `rgba(148,163,184,${alpha})`
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`
}

export const splitBigDuration = (sec: number): { num: string; unit: 'hour' | 'minute' } => {
  if (sec >= 3600) {
    const hours = sec / 3600
    return { num: hours >= 100 ? String(Math.round(hours)) : hours.toFixed(1), unit: 'hour' }
  }
  if (sec > 0) return { num: String(Math.round(sec / 60)), unit: 'minute' }
  return { num: '0', unit: 'minute' }
}

export const percentOf = (value: number, total: number): number =>
  total > 0 ? Math.round((value / total) * 100) : 0
