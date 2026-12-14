import { playOnlineList } from '@/core/list'

type StatsItem = LX.Player.PlayStatsItem

const musicInfoId = (item: StatsItem | undefined): string | undefined =>
  (item?.musicInfo as LX.Music.MusicInfo | null)?.id

export const playStatsRecords = (
  items: StatsItem[],
  index: number,
  listId: string,
  random = false
): boolean => {
  const playable = items.filter((item) => item.musicInfo)
  if (!playable.length) return false

  const seen = new Set<string>()
  const deduped: StatsItem[] = []
  for (const item of playable) {
    const id = musicInfoId(item)
    if (!id || seen.has(id)) continue
    seen.add(id)
    deduped.push(item)
  }
  if (!deduped.length) return false

  let queue = deduped
  let targetIndex = index
  if (random) {
    queue = deduped.slice().sort(() => Math.random() - 0.5)
    targetIndex = 0
  } else {
    const targetId = musicInfoId(items[index])
    const found = deduped.findIndex((item) => musicInfoId(item) === targetId)
    targetIndex = Math.max(found, 0)
  }

  void playOnlineList(
    listId,
    queue.map((item) => item.musicInfo) as LX.Music.MusicInfoOnline[],
    targetIndex
  )
  return true
}
