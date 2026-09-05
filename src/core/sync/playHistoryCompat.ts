const readString = (value: unknown, key: string): string => {
  if (!value || typeof value !== 'object' || !(key in value)) return ''
  const candidate = value[key]
  return typeof candidate === 'string' ? candidate : ''
}

const readNumber = (value: unknown, key: string): number | null => {
  if (!value || typeof value !== 'object' || !(key in value)) return null
  const candidate = value[key]
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null
}

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

export const convertLegacyPlayHistory = (history: unknown): LX.Player.PlayStatsItem[] => {
  if (!Array.isArray(history)) return []
  return history.flatMap((value): LX.Player.PlayStatsItem[] => {
    if (!value || typeof value !== 'object' || !('musicInfo' in value)) return []
    const musicInfo = value.musicInfo
    if (!musicInfo || typeof musicInfo !== 'object') return []
    const id = readString(musicInfo, 'id')
    const source = readString(musicInfo, 'source')
    const name = readString(musicInfo, 'name')
    if (!id || !source || !name) return []
    const singer = readString(musicInfo, 'singer')
    const meta = 'meta' in musicInfo ? musicInfo.meta : null
    const album = readString(meta, 'albumName')
    const playedAt = readNumber(value, 'playedAt')
    if (playedAt == null || playedAt <= 0) return []
    const playTime = Math.max(0, readNumber(value, 'playTime') ?? 0)
    const maxTime = Math.max(0, readNumber(value, 'maxTime') ?? 0)
    const historyId = readString(value, 'id')
    return [
      {
        id: historyId || `${id}_${playedAt}`,
        musicId: id,
        source: source as LX.Source,
        mode: source === 'local' ? 'local' : 'online',
        playedAt,
        playTime,
        maxTime,
        quality: null,
        name,
        singer,
        album,
        fingerprint: `${normalize(name)}|${normalize(singer)}|${normalize(album)}`,
        musicInfo: musicInfo as LX.Music.MusicInfo,
      },
    ]
  })
}

export const sanitizePlayStats = (stats: unknown): LX.Player.PlayStatsItem[] => {
  if (!Array.isArray(stats)) return []
  return stats.filter((value): value is LX.Player.PlayStatsItem => {
    if (!value || typeof value !== 'object') return false
    return (
      readString(value, 'id') !== '' &&
      readString(value, 'musicId') !== '' &&
      readString(value, 'source') !== '' &&
      readString(value, 'name') !== '' &&
      (readNumber(value, 'playedAt') ?? 0) > 0 &&
      readNumber(value, 'playTime') != null &&
      readNumber(value, 'maxTime') != null
    )
  })
}

export const restoreCompatiblePlayStats = (
  playStats: unknown,
  playHistory: unknown
): LX.Player.PlayStatsItem[] => {
  const current = sanitizePlayStats(playStats)
  if (current.length || (Array.isArray(playStats) && playStats.length === 0)) return current
  return convertLegacyPlayHistory(playHistory)
}
