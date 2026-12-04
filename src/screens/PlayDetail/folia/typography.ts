type Font = 'sans' | 'serif' | 'mono'
export type FoliaSubtitleContent = 'inherit' | 'translation' | 'romanization' | 'both' | 'none'
export const FOLIA_MV_RESOLUTIONS = [480, 720, 1080] as const
export type FoliaMvResolution = typeof FOLIA_MV_RESOLUTIONS[number]
type FirstRow = 'current' | 'translation' | 'romanization'
type FollowRow = 'next' | 'translation' | 'romanization'
type Rows = FirstRow | `${FirstRow}+${FollowRow}` | `${FirstRow}+${FollowRow}+${FollowRow}`
type Layout = Rows | `${Rows}|only`

const font = (value: unknown): value is Font =>
  value === 'sans' || value === 'serif' || value === 'mono'

export function foliaFontFallbacks(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const names = value.flatMap((entry: unknown) => {
    if (typeof entry !== 'string') return []
    const name = entry.trim()
    return /^[a-zA-Z0-9 ._\-\u00A0-\uFFFF]{1,64}$/.test(name) ? [name] : []
  })
  return [...new Set(names)].slice(0, 2)
}

function foliaWordColors(value: unknown): Array<{ word: string; color: string }> {
  if (!Array.isArray(value)) return []
  const words = new Map<string, string>()
  for (const entry of value.slice(0, 24)) {
    const word = typeof entry?.word === 'string' ? entry.word.trim() : ''
    const color = entry?.color
    if (word && word.length <= 32 && typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) {
      words.set(word, color.toLowerCase())
    }
  }
  return Array.from(words, ([word, color]) => ({ word, color }))
}

const numberInRange = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback

const layout = (value: unknown): Layout | null =>
  typeof value === 'string' &&
  /^(current|translation|romanization)(\+(next|translation|romanization)){0,2}(\|only)?$/.test(value)
    ? value as Layout
    : null

export function createFoliaTypographyBackup(source: Record<string, unknown>) {
  const intensity: 'normal' | 'calm' | 'chaotic' =
    source.intensity === 'calm' || source.intensity === 'chaotic' ? source.intensity : 'normal'
  return {
    version: 1 as const,
    text: {
      intensity,
      font: font(source.font) ? source.font : 'sans' as const,
      fontFallbacks: foliaFontFallbacks(source.fontFallbacks),
      weight: numberInRange(source.weight, 0, 900, 0),
      scale: numberInRange(source.scale, 0.5, 2, 1),
      subtitleFont: font(source.subtitleFont) ? source.subtitleFont : '' as const,
      subtitleFontFallbacks: foliaFontFallbacks(source.subtitleFontFallbacks),
      subtitleContent: (
        source.subtitleContent === 'translation' || source.subtitleContent === 'romanization' ||
        source.subtitleContent === 'both' || source.subtitleContent === 'none'
          ? source.subtitleContent : 'inherit'
      ) as FoliaSubtitleContent,
      hideBottomSubtitle: source.hideBottomSubtitle === true,
      flatLyrics: source.flatLyrics === true,
      wordColors: foliaWordColors(source.wordColors),
      subtitleWeight: numberInRange(source.subtitleWeight, 0, 900, 0),
      subtitleScale: numberInRange(source.subtitleScale, 0.5, 2, 1),
      layout: layout(source.layout),
      subtitleOpacity: numberInRange(source.subtitleOpacity, 0, 1, 1),
      subtitleBackground: source.subtitleBackground === true,
      upcomingBlur: source.upcomingBlur === true,
      harmony: source.harmony === true,
      harmonyBackground: source.harmonyBackground === true,
      reducedMotion: source.reducedMotion === true,
      followSystemMotion: source.followSystemMotion === true,
      animateStyleSwitch: source.animateStyleSwitch === true,
      staticRendering: source.staticRendering === true,
      mvResolution: FOLIA_MV_RESOLUTIONS.find((value) => source.mvResolution === value) ?? 480,
      coverColor: source.coverColor === true,
    },
  }
}

export type FoliaTypographyBackup = ReturnType<typeof createFoliaTypographyBackup>

export function normalizeFoliaTypographyBackup(value: unknown): FoliaTypographyBackup | null {
  if (value == null || typeof value !== 'object') return null
  const { version, text } = value as Partial<FoliaTypographyBackup>
  if (version !== 1 || !text || typeof text !== 'object' || Array.isArray(text)) return null
  return createFoliaTypographyBackup(text)
}
