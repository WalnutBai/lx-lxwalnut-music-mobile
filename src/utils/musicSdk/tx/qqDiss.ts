const parseCount = (value: unknown) => {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return
  const count = Number(value)
  return Number.isSafeInteger(count) && count >= 0 ? count : undefined
}

export const parseQQDissPage = (data: any, begin: number, legacyTotal?: number) => {
  if (!Array.isArray(data?.songlist)) return
  const list: any[] = data.songlist
  const total = parseCount(data.total_song_num) ?? parseCount(data.songnum) ?? legacyTotal
  const hasMore =
    data.hasmore === true ||
    data.hasmore === 1 ||
    data.hasmore === '1' ||
    (total !== undefined && begin + list.length < total)
  return { list, total, hasMore }
}
