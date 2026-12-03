interface ParsedLine {
  time: number
  text: string
  extendedLyrics: string[]
}

interface ParsedInput {
  lines: ParsedLine[]
  translations?: ParsedLine[]
  romanizations?: ParsedLine[]
  wordLines?: { time: number; words: { text: string; startTime: number; time: number }[] }[]
  adjustment: number
  duration: number
}

type TimedWord = { text: string; startTime: number; endTime: number }

export interface FoliaLine {
  fullText: string
  startTime: number
  endTime: number
  words: TimedWord[]
  translation?: string
  romanization?: string
}

export function buildFoliaLines({
  lines, translations, romanizations, wordLines, adjustment, duration,
}: ParsedInput): FoliaLine[] {
  const wordsByTime = new Map(wordLines?.map(({ time, words }) => [time, words]))
  const playbackTime = (time: number) => Math.max(0, time - adjustment) / 1000

  return lines.map(({ time, text, extendedLyrics }, index) => {
    const startTime = playbackTime(time)
    const words = wordsByTime.get(time)?.map((word) => ({
      text: word.text,
      startTime: playbackTime(time + word.startTime),
      endTime: playbackTime(time + word.startTime + word.time),
    }))
    const next = lines[index + 1]
    const plainEnd = next ? playbackTime(next.time) : Math.max(startTime, duration || startTime + 4)
    const endTime = words?.length ? Math.max(...words.map((word) => word.endTime)) : plainEnd
    return {
      fullText: text,
      startTime,
      endTime,
      words: words?.length ? words : [{ text, startTime, endTime }],
      translation: translations?.[index]?.extendedLyrics[extendedLyrics.length],
      romanization: romanizations?.[index]?.extendedLyrics[extendedLyrics.length],
    }
  })
}

export interface FoliaClockAnchor {
  revision: number
  sequence: number
  position: number
  rate: number
  playing: boolean
  foreground?: boolean
}

export const FOLIA_MODES = [
  'monet',
  'hanabi',
  'diorama',
  'nebbia',
  'kinetic',
  'sonnet',
  'prompt',
  'tempera',
  'lumiere',
  'machi',
  'metaphor',
  'classic',
  'cadenza',
  'partita',
  'fume',
  'tilt',
  'claddagh',
  'pendolo',
  'cappella',
] as const
export type FoliaMode = (typeof FOLIA_MODES)[number]

export function isFoliaExternalPage(value: unknown): value is string {
  if (typeof value !== 'string' || /[\s\\]/.test(value)) return false
  const authority = /^https:\/\/([^/?#]+)/i.exec(value)?.[1]
  if (!authority) return false
  const host = /^([a-z0-9.-]+)(?::[0-9]{1,5})?$/i.exec(authority)?.[1]
  return !!host && host.replace(/\.$/, '').toLowerCase() !== 'folia.lx.invalid'
}

export function normalizeFoliaRandomModes(value?: unknown): FoliaMode[] {
  const selected = Array.isArray(value) ? FOLIA_MODES.filter((mode) => value.includes(mode)) : []
  return selected.length ? selected : [...FOLIA_MODES]
}

export function createFoliaRandomPicker(random = Math.random) {
  let previousSongId: string | null = null
  return (songId: string | null, enabled: boolean, current: 'native' | FoliaMode, pool: unknown) => {
    const songChanged = songId !== null && previousSongId !== null && songId !== previousSongId
    if (!enabled || songId !== null) previousSongId = songId
    if (!enabled) return null

    const selected = normalizeFoliaRandomModes(pool)
    if (!songChanged && selected.some((mode) => mode === current)) return null
    const alternatives = selected.filter((mode) => mode !== current)
    const candidates = alternatives.length ? alternatives : selected
    const choice = candidates[Math.floor(random() * candidates.length)]
    return choice !== current ? choice : null
  }
}

export interface FoliaSong {
  trackId?: string | null
  revision: number
  mode: FoliaMode
  duration: number
  lines: FoliaLine[]
  title: string
  artist: string
  album: string
  cover: string | null
  isDaylight: boolean
  blendEdges?: boolean | 'left'
  statusBarInset?: number
  canSeek: boolean
  subtitles: 'both' | 'translation' | 'romanization' | 'none'
}

export type FoliaMessage = { type: 'song'; song: FoliaSong; clock: FoliaClockAnchor }
  | { type: 'clock'; clock: FoliaClockAnchor }

export function isFoliaFirstFrame(message: unknown, revision: number): boolean {
  if (!message || typeof message !== 'object') return false
  const frame = message as Record<string, unknown>
  return revision > 0 && frame.type === 'first-frame' && frame.revision === revision
}

export type FoliaEdgeTones = [string, string, string]

const isFoliaColor = (color: unknown): color is string =>
  typeof color === 'string' && color.length === 7 && /^#[0-9a-f]{6}$/i.test(color)

export function readFoliaBackground(message: unknown, revision: number): string | null {
  if (!message || typeof message !== 'object') return null
  const { type, revision: frameRevision, color } = message as Record<string, unknown>
  return type === 'background' && frameRevision === revision && isFoliaColor(color) ? color : null
}

export function readFoliaEdgeTones(value: unknown): FoliaEdgeTones | null {
  if (!Array.isArray(value) || value.length !== 3) return null
  const [top, middle, bottom] = value
  return isFoliaColor(top) && isFoliaColor(middle) && isFoliaColor(bottom) ? [top, middle, bottom] : null
}

export function resolveFoliaSampledTone(
  pixels: ArrayLike<number>,
  isDaylight: boolean,
  previous?: string | null
): string | null {
  const totals = [0, 0, 0]
  let count = 0
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue
    totals[0] += pixels[i]
    totals[1] += pixels[i + 1]
    totals[2] += pixels[i + 2]
    count++
  }
  if (!count) return null

  const rgb = totals.map((channel) => channel / count)
  const brightness = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  const neutral = isDaylight ? 255 : 0
  const mix = isDaylight
    ? (brightness < 174 ? (174 - brightness) / (255 - brightness) : 0)
    : (brightness > 104 ? (brightness - 104) / brightness : 0)
  const channels = rgb.map((channel, index) => {
    const adjusted = channel + (neutral - channel) * mix
    const from = previous ? parseInt(previous.slice(1 + index * 2, 3 + index * 2), 16) : adjusted
    return Math.round(from + (adjusted - from) * 0.35).toString(16).padStart(2, '0')
  })
  return `#${channels.join('')}`
}

export function resolveFoliaEdgeTones(
  pixels: Uint8ClampedArray,
  isDaylight: boolean,
  fallback: string,
  previous?: FoliaEdgeTones | null
): FoliaEdgeTones | null {
  const bandSize = pixels.length / 3
  const top = resolveFoliaSampledTone(pixels.subarray(0, bandSize), isDaylight, previous?.[0])
  const middle = resolveFoliaSampledTone(pixels.subarray(bandSize, bandSize * 2), isDaylight, previous?.[1])
  const bottom = resolveFoliaSampledTone(pixels.subarray(bandSize * 2), isDaylight, previous?.[2])
  if (!top && !middle && !bottom) return previous ?? null

  const tones: FoliaEdgeTones = [
    top ?? previous?.[0] ?? fallback,
    middle ?? previous?.[1] ?? fallback,
    bottom ?? previous?.[2] ?? fallback,
  ]
  return previous && tones.every((tone, index) => tone === previous[index]) ? previous : tones
}

export function findFoliaLine(lines: FoliaLine[], seconds: number) {
  let lo = 0
  let hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (lines[mid].startTime <= seconds) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

export function createFoliaClock() {
  let anchor: FoliaClockAnchor | undefined
  let receivedAt = 0
  return {
    accept(next: FoliaClockAnchor, now: number) {
      if (anchor && (next.revision < anchor.revision || next.sequence <= anchor.sequence)) return false
      anchor = next
      receivedAt = now
      return true
    },
    at(now: number) {
      if (!anchor) return 0
      if (!anchor.playing || anchor.foreground === false) return anchor.position
      return anchor.position + (Math.max(0, now - receivedAt) / 1000) * anchor.rate
    },
  }
}
