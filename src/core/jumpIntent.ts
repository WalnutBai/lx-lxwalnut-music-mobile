/**
 * 「长按播放器 → 定位当前歌曲所在列表」的跳转意图。
 *
 * 背景：早期实现用 global.lx.jumpMyListPosition / jumpTxPlaylistPosition /
 * jumpKgPlaylistPosition 三个布尔位传递意图，表达不了「平台内的哪一张子列表」
 * （QQ 光推荐区就有 6 个 section），于是平台内单曲只能掉进兜底、被误判成「我的列表」。
 *
 * 现在统一成一个结构化的意图对象，三层各司其职：
 *   1. 分发器（`event/appEvent.ts` 的 `jumpListPosition`）——只负责「算出来要跳到哪」，
 *      把 listId 归一化成 JumpIntent，并切换 navActiveId。
 *   2. 平台页（`TxPlaylist` / `KgPlaylist` / `MyPlaylist`）——负责「切到目标子页」，
 *      它们在 `OnlinePlaylist` 里是互斥渲染的，切 nav 会真的卸载重挂，所以挂载时消费即可。
 *   3. 子列表（`PlaylistList` / `SonglistDetail` / 各 `RecSongs` / `KgTopCard` …）——
 *      负责「滚到那首歌」，它们统一靠 `playerState.playMusicInfo.listId` 匹配自己。
 *
 * 消费规则（避免标志位残留）：
 *   - 平台页挂载时 / 收到 `jumpListPosition` 事件时 peek 一次；
 *     若已经停在目标子页 → 自己 clear（子列表会靠事件监听滚到歌曲）；
 *     若需要切子页 → 保留意图，交给即将挂载的子列表 clear。
 *   - 子列表挂载时 peek，确认这次挂载是「跳转驱动」的，做完定位后 clear。
 *   - 平台页返回首页（goHome）时无条件 clear。
 */
import playerState from '@/store/player/state'

export type JumpIntentKind =
  /** 我的列表（默认列表 / 我喜欢 / 试听列表 / 下载列表 / 用户自建列表） */
  | 'userList'
  /** 在线歌单详情（listId 形如 `wy__123` / `tx__123` / `kg__123`） */
  | 'songlist'
  /** 平台内的推荐歌曲列表（每日推荐 / 新歌速递 / 主页推荐 / 雷达 / 推荐歌单 / 猜你喜欢） */
  | 'dailyRec'
  /** 酷狗「歌曲推荐」的某张卡片 */
  | 'topCard'
  /** 网易私人 FM */
  | 'personalFm'
  /** 网易云盘 */
  | 'cloud'
  /** 搜索结果列表 */
  | 'search'
  /** 播放历史 */
  | 'playHistory'

export interface JumpIntent {
  /** 所属平台；`''` 表示与平台无关（我的列表 / 搜索 / 播放历史） */
  source: '' | 'wy' | 'tx' | 'kg'
  kind: JumpIntentKind
  /** 在线歌单 id / 酷狗 topCard 的 cardId */
  id?: string
  /** 平台页的子页标识（各平台页 Page 联合类型的成员） */
  section?: string
}

export const setJumpIntent = (intent: JumpIntent | null) => {
  global.lx.jumpIntent = intent
}

/** 读取但不消费 */
export const peekJumpIntent = (): JumpIntent | null => global.lx.jumpIntent

/** 读取并清空 */
export const takeJumpIntent = (): JumpIntent | null => {
  const intent = global.lx.jumpIntent
  global.lx.jumpIntent = null
  return intent
}

export const clearJumpIntent = () => {
  global.lx.jumpIntent = null
}

/** 取出当前正在播放的歌曲信息（兼容播放器内部的 `progress` 包装） */
export const getPlayingMusicInfo = (): LX.Music.MusicInfo | null => {
  const raw = playerState.playMusicInfo.musicInfo
  if (!raw) return null
  return 'progress' in raw ? raw.metadata.musicInfo : raw
}

/**
 * 列表数据是异步拉的：子列表挂载那一刻，目标歌曲可能还没进列表。
 * 这里做有限次重试，直到目标歌曲出现在列表里再滚过去。
 *
 * @returns 清理函数（放进 `useEffect` 的返回值即可）
 */
export const scrollToPlayingWhenReady = (
  getList: () => LX.Music.MusicInfoOnline[] | undefined,
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void,
  info: LX.Music.MusicInfoOnline,
  options?: { maxTries?: number; interval?: number }
): (() => void) => {
  const maxTries = options?.maxTries ?? 20
  const interval = options?.interval ?? 300
  let tries = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let cancelled = false

  const tick = () => {
    if (cancelled) return
    tries++
    const list = getList()
    if (list?.some((item) => item.id === info.id)) {
      scrollToInfo(info)
      return
    }
    if (tries < maxTries) timer = setTimeout(tick, interval)
  }

  timer = setTimeout(tick, interval)
  return () => {
    cancelled = true
    if (timer) clearTimeout(timer)
  }
}
