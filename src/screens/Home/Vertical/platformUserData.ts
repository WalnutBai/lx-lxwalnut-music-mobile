/**
 * 样式四「我的」页 · 平台用户数据聚合（2026-10-03）
 *
 * 把三个平台（wy/tx/kg）已登录用户的「收藏歌曲数 + 自建/收藏歌单列表」收敛成一个 hook，
 * 供 MyPage 顶部用户卡片（切换平台后显示对应用户名与数量）与 PlaylistManage（底部歌单区）共用。
 * 数据源全部复用启动期 initUserApi 已写入的 store/user 状态（响应式），不重复发请求：
 * - wy：useWySubscribedPlaylists（全部歌单，含自建+订阅）+ useWyUid，
 *   「我喜欢」= 名字以「喜欢的音乐」结尾的歌单（与 MyPlaylist/index.tsx 同一口径），
 *   自建/收藏判定复用 MyPlaylist/PlaylistList 的 isCollectedWyPlaylist
 * - tx：useTxSubscribedPlaylists（isFavorites/isCollected 标记齐全）
 * - kg：useKgSubscribedPlaylists（createdList+collectedList 合集，isCollected 标记；
 *   「我喜欢」= 自建列表第一个（与 KgPlaylist/index.tsx 同一口径）
 */
import { useMemo } from 'react'
import {
  useKgSubscribedPlaylists,
  useTxSubscribedPlaylists,
  useWySubscribedPlaylists,
  useWyUid,
} from '@/store/user/hook'
import type {
  KgPlaylistInfo,
  SubscribedPlaylistInfo,
  TxPlaylistInfo,
} from '@/store/user/state'
import { type ListInfoItem } from '@/store/songlist/state'
import { isCollectedWyPlaylist } from '@/screens/Home/Views/MyPlaylist/PlaylistList'

export type MyPageSource = 'local' | 'wy' | 'tx' | 'kg'

/** 用户卡片展开切换的选项清单（本地 + 三平台）；title 与在线列表切换卡片一致，图标为各平台 SvgIcon */
export const MY_PAGE_SOURCES: ReadonlyArray<{
  id: MyPageSource
  title: string
  icon: string
}> = [
  { id: 'local', title: '本地用户', icon: 'artist' },
  { id: 'tx', title: 'QQ音乐', icon: 'platform-qq' },
  { id: 'wy', title: '网易音乐', icon: 'platform-netease' },
  { id: 'kg', title: '酷狗音乐', icon: 'platform-kugou' },
]

/** 传给歌单详情页（SonglistDetail）的信息；kg 需要 listid（详情接口按 listid 取歌） */
export type OnlinePlaylistInfo = ListInfoItem & { listid?: number }

export interface PlatformPlaylistRow {
  id: string
  name: string
  cover: string
  songCount: number
  info: OnlinePlaylistInfo
}

export interface PlatformUserData {
  /** 该用户「我喜欢 / 收藏的歌曲」数量 */
  favCount: number
  /** 该用户「我喜欢 / 收藏的歌曲」歌单本身（点「我的收藏」卡片时打开它），local 为 null */
  favorites: PlatformPlaylistRow | null
  created: PlatformPlaylistRow[]
  collected: PlatformPlaylistRow[]
}

const buildWyRow = (p: SubscribedPlaylistInfo): PlatformPlaylistRow => ({
  id: String(p.id),
  name: p.name,
  cover: p.coverImgUrl,
  songCount: p.trackCount,
  info: {
    id: String(p.id),
    name: p.name,
    author: '',
    img: p.coverImgUrl,
    play_count: '',
    desc: p.description,
    source: 'wy',
    userId: p.userId,
    total: p.trackCount,
  },
})

const buildTxRow = (p: TxPlaylistInfo): PlatformPlaylistRow => ({
  // ⚠️ store 里的 tx 歌单 id 是 dataInit 加过前缀的 `tx__<dirid>`，歌单详情接口要裸 id
  // （normalizeListDetailId 只对 URL 形态剥前缀，「tx__数字」会原样透传导致 QQ 详情接口失败）
  id: String(p.id).replace(/^tx__/, ''),
  name: p.name,
  cover: p.cover,
  songCount: p.songCount,
  info: {
    id: String(p.id).replace(/^tx__/, ''),
    name: p.name,
    author: '',
    img: p.cover,
    play_count: '',
    desc: p.desc,
    source: 'tx',
    userId: '',
    total: p.songCount,
  },
})

const buildKgRow = (p: KgPlaylistInfo, isFavorites: boolean): PlatformPlaylistRow => ({
  id: String(p.id),
  name: p.name,
  cover: p.cover,
  songCount: p.songCount,
  info: {
    id: String(p.id),
    listid: p.listid,
    name: p.name,
    author: '',
    img: p.cover,
    play_count: '',
    desc: p.desc,
    source: 'kg',
    userId: '',
    total: p.songCount,
    isFavorites,
  },
})

export const usePlatformUserData = (source: MyPageSource): PlatformUserData => {
  // 三个平台的 store 钩子无条件调用（都是轻量 useState + 事件订阅），local 时不消费
  const wyPlaylists = useWySubscribedPlaylists()
  const wyUid = useWyUid()
  const txPlaylists = useTxSubscribedPlaylists()
  const kgPlaylists = useKgSubscribedPlaylists()

  return useMemo(() => {
    if (source === 'wy') {
      const liked = wyPlaylists.find((p) => p.name.endsWith('喜欢的音乐'))
      const created = wyPlaylists
        .filter(
          (p) =>
            !isCollectedWyPlaylist(p, wyUid) && (!liked || String(p.id) !== String(liked.id))
        )
        .map(buildWyRow)
      const collected = wyPlaylists
        .filter((p) => isCollectedWyPlaylist(p, wyUid))
        .map(buildWyRow)
      return {
        favCount: liked?.trackCount ?? 0,
        favorites: liked ? buildWyRow(liked) : null,
        created,
        collected,
      }
    }
    if (source === 'tx') {
      const created = txPlaylists.filter((p) => !p.isCollected)
      const favorites = created.find((p) => p.isFavorites)
      return {
        favCount: favorites?.songCount ?? 0,
        favorites: favorites ? buildTxRow(favorites) : null,
        // 自建歌单列表排除「我喜欢」本身：它已在「我的收藏」卡片单独展示，不能重复出现
        created: created.filter((p) => !p.isFavorites).map(buildTxRow),
        collected: txPlaylists.filter((p) => p.isCollected).map(buildTxRow),
      }
    }
    if (source === 'kg') {
      const created = kgPlaylists.filter((p) => !p.isCollected)
      return {
        favCount: created[0]?.songCount ?? 0,
        favorites: created[0] ? buildKgRow(created[0], true) : null,
        // 自建列表第一个是「我喜欢」（已在「我的收藏」卡片单独展示），从列表里剔除
        created: created.slice(1).map((p) => buildKgRow(p, false)),
        collected: kgPlaylists.filter((p) => p.isCollected).map((p) => buildKgRow(p, false)),
      }
    }
    return { favCount: 0, favorites: null, created: [], collected: [] }
  }, [source, wyPlaylists, wyUid, txPlaylists, kgPlaylists])
}
