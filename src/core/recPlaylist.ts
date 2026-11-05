import { addListMusics, clearListMusics, createUserList, getListMusics } from '@/core/list'
import listState from '@/store/list/state'
import { normalizeOnlineMusicInfo } from '@/utils'

/**
 * 临时歌单（每日推荐 / 猜你喜欢 / 云盘）的歌曲内存缓存：列表 id → 歌曲。
 *
 * 为什么需要它（2026-11-03，用户第四次反馈"永远只有 1 首"）：
 * 这些歌单是**运行时生成**的，写库之后详情页通过 `getListMusics` 回读，只稳定拿到 1 首
 * （日志：写 30 → 读 1 → 后台补写读到 30，但界面用的还是那份 1）。
 * 与其继续和存储层较劲，不如把**本次要展示的歌曲**直接留在内存里，详情页优先用它 ——
 * 用户看到的就是 QQ 一次返回的那 30 首。用户自建歌单/收藏不受影响（缓存里没有它们的 id）。
 */
export const recSongsCache = new Map<string, LX.Music.MusicInfo[]>()

/**
 * 一首歌的稳定标识。
 * 2026-11-03：QQ 每日推荐返回的歌 `id` 可能是**空串**（日志 `去重后=0` 就是被我按空 key 全滤掉了），
 * 所以这里多兜几层，最后连歌名+歌手都用上 —— 只用来**判重**，不参与其它逻辑。
 */
const keyOf = (song: LX.Music.MusicInfo) => {
  const meta = (song as any)?.meta ?? {}
  const key =
    song?.id ||
    (song as any)?.songmid ||
    (song as any)?.songId ||
    meta.songmid ||
    meta.songId ||
    meta.musicId ||
    meta.hash ||
    ''
  return String(key) || `${song?.name ?? ''}__${song?.singer ?? ''}`
}

/**
 * 把一批在线歌曲落成一个**普通歌单**，返回列表 id。
 *
 * 用途（2026-10-31 用户要求）：每日推荐 / 猜你喜欢 / 网易云盘 这几处内容本质就是"一串歌"，
 * 用户希望它们打开后跟**普通歌单**长得一样（歌单详情：封面 + 歌曲列表 + 播放全部）。
 *
 * 每一步都用 `step()` 打点（2026-11-03）：之前日志只在最后打一行，
 * `await` 一旦卡住就什么也看不到 —— 现在能直接看出停在哪一步。
 */
export const saveSongsAsPlaylist = async (
  id: string,
  name: string,
  songs: LX.Music.MusicInfo[]
): Promise<string | null> => {
  const step = (stage: string) => {
    if (__DEV__) console.log(`[recPlaylist] ${stage} id=${id}`)
  }
  step(`enter songs=${songs.length}`)
  if (!songs.length) return null

  // 去重：同一个 id 的歌在列表里会被当成同一首（表现为"写了 30 首只剩 1 首"）
  const normalized = normalizeOnlineMusicInfo(songs)
  const seen = new Set<string>()
  const unique = normalized.filter((song) => {
    const key = keyOf(song)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  /*
    ⚠️ 去重失败时**不能把整批丢掉**（2026-11-03 现场日志：去重后=0，什么也没写）。
    正常情况下 `keyOf` 一定拿得到东西；万一平台给了全部空 id，就原样写入，让 native 自己处理。
  */
  const finalSongs = unique.length ? unique : normalized
  step(`去重后=${unique.length} 采用=${finalSongs.length}`)
  if (!finalSongs.length) return null

  const exists = listState.userList.some((list) => list.id === id)
  step(`exists=${exists}`)
  if (!exists) {
    await createUserList(listState.userList.length, [
      { id, name, locationUpdateTime: null, origin: 'created' },
    ])
    step('列表已创建')
  } else {
    await clearListMusics([id])
    step('列表已清空')
  }

  // 先落内存：详情页优先读它，保证一次就能显示全（不依赖存储层回读）
  recSongsCache.set(id, finalSongs)

  await addListMusics(id, finalSongs, 'bottom')
  step('批量写入完成')

  /*
    读回校验**必须放后台**，不能 await（2026-11-03）：
    对刚创建的列表 `getListMusics` 不返回，会卡住整条链路导致"点了进不去"。
    现在先让页面进去，补写失败也只是少几首歌。
  */
  void (async () => {
    try {
      const written = await getListMusics(id)
      if (written.length < finalSongs.length) {
        const have = new Set(written.map((song) => keyOf(song)))
        for (const song of finalSongs) {
          const key = keyOf(song)
          if (have.has(key)) continue
          have.add(key)
          await addListMusics(id, [song], 'bottom')
        }
        step(`后台补写完成（原 ${written.length} → ${have.size}）`)
      }
      /*
        ⚠️ 补完必须**主动通知界面重读**（2026-11-03 最后一环）：
        `addListMusics` 触发的事件里，`MusicList` 读到的还是旧的 1 首（日志 `local copy event updated 数量=1`），
        之后没有新事件 → 数据已经是 30 首，界面仍停在 1 首。
        这里统一发一次 `myListMusicUpdate`，让 `MusicList` / `useMyList` 重新取数。
      */
      global.app_event.myListMusicUpdate([id])
    } catch (err: any) {
      console.warn(`[recPlaylist] 后台补写失败：${err?.message ?? err}`)
    }
  })()

  return id
}
