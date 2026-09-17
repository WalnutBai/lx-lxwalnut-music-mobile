/**
 * 模糊匹配正则（关键字各字符之间允许有间隔）。
 * ⚠️ 全项目只有这一个编译点：过滤是**逐字输入**触发的，若每个 item 各编译一次正则会明显卡。
 */
const buildFuzzyRegex = (textLower: string) => {
  const chars = textLower.split('').map((c) => c.replace(/[.*+?^${}()|[\]\\]/, '\\$&'))
  return new RegExp(chars.join('.*'), 'i')
}

/**
 * 在线歌曲列表的关键字过滤（歌单详情页 / 专辑详情页 / 歌手详情页「所有歌曲」Tab 共用，只有这一份实现）。
 *
 * @param fuzzy true = 模糊匹配（关键字各字符之间允许有间隔）；false 或不传 = 精确子串匹配。
 *
 * ⚠️ 匹配字段为「歌名 + 歌手 + 专辑名」，与这些页面的搜索栏语义一致。
 */
export const filterOnlineList = (
  list: LX.Music.MusicInfoOnline[],
  keyword: string,
  fuzzy = false
): LX.Music.MusicInfoOnline[] => {
  if (!keyword.trim()) return list
  const textLower = keyword.trim().toLowerCase()
  if (!fuzzy) {
    // 严格模式：精确子串匹配
    return list.filter(
      (song) =>
        song.name?.toLowerCase().includes(textLower) ||
        song.singer?.toLowerCase().includes(textLower) ||
        (song as any).meta?.albumName?.toLowerCase().includes(textLower)
    )
  }
  // 模糊模式：允许字符间有间隔
  const regex = buildFuzzyRegex(textLower)
  return list.filter((song) => {
    const str = `${song.name}${song.singer}${(song as any).meta?.albumName || ''}`
    return regex.test(str)
  })
}

/**
 * 专辑列表的关键字过滤（歌手详情页「所有专辑」Tab 专用）。
 *
 * ⚠️ 只匹配**专辑名**，不匹配歌手 / 曲目 —— 用户明确要求「专辑内的搜索就是只搜专辑名」，
 * 与同页「所有歌曲」Tab 的 `filterOnlineList`（歌名 / 歌手 / 专辑名三字段）语义不同，**别合并**。
 */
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
