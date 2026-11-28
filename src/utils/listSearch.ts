const buildFuzzyRegex = (textLower: string) => {
  const chars = textLower.split('').map((c) => c.replace(/[.*+?^${}()|[\]\\]/, '\\$&'))
  return new RegExp(chars.join('.*'), 'i')
}

export const filterOnlineList = (
  list: LX.Music.MusicInfoOnline[],
  keyword: string,
  fuzzy = false
): LX.Music.MusicInfoOnline[] => {
  if (!keyword.trim()) return list
  const textLower = keyword.trim().toLowerCase()
  if (!fuzzy) {
    return list.filter(
      (song) =>
        song.name?.toLowerCase().includes(textLower) ||
        song.singer?.toLowerCase().includes(textLower) ||
        (song as any).meta?.albumName?.toLowerCase().includes(textLower)
    )
  }
  const regex = buildFuzzyRegex(textLower)
  return list.filter((song) => {
    const str = `${song.name}${song.singer}${(song as any).meta?.albumName || ''}`
    return regex.test(str)
  })
}

export const filterAlbumList = <T extends { name?: string }>(
  list: T[],
  keyword: string,
  fuzzy = false
): T[] => {
  if (!keyword.trim()) return list
  const textLower = keyword.trim().toLowerCase()
  if (!fuzzy) return list.filter((album) => album.name?.toLowerCase().includes(textLower))
  const regex = buildFuzzyRegex(textLower)
  return list.filter((album) => regex.test(album.name ?? ''))
}
