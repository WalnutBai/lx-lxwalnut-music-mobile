import { useEffect, useMemo, useState } from 'react'
import { getListDetail } from '@/core/songlist'
import {
  useKgSubscribedPlaylists,
  useTxSubscribedPlaylists,
  useWySubscribedPlaylists,
  useWyUid,
} from '@/store/user/hook'
import type { KgPlaylistInfo, SubscribedPlaylistInfo, TxPlaylistInfo } from '@/store/user/state'
import { type ListInfoItem } from '@/store/songlist/state'
import { isCollectedWyPlaylist } from '@/screens/Home/Views/MyPlaylist/PlaylistList'

export type MyPageSource = 'local' | 'wy' | 'tx' | 'kg'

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

export type OnlinePlaylistInfo = ListInfoItem & { listid?: number; dirid?: number }

interface PlatformPlaylistRow {
  id: string
  name: string
  cover: string
  songCount: number
  info: OnlinePlaylistInfo
}

interface PlatformUserData {
  favCount: number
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
  id: String(p.id).replace(/^tx__/, ''),
  name: p.name,
  cover: p.cover,
  songCount: p.songCount,
  info: {
    id: String(p.id).replace(/^tx__/, ''),
    dirid: p.dirid,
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
  const wyPlaylists = useWySubscribedPlaylists()
  const wyUid = useWyUid()
  const txPlaylists = useTxSubscribedPlaylists()
  const kgPlaylists = useKgSubscribedPlaylists()

  const result = useMemo(() => {
    if (source === 'wy') {
      const liked = wyPlaylists.find((p) => p.name.endsWith('喜欢的音乐'))
      const created = wyPlaylists
        .filter(
          (p) => !isCollectedWyPlaylist(p, wyUid) && (!liked || String(p.id) !== String(liked.id))
        )
        .map(buildWyRow)
      const collected = wyPlaylists.filter((p) => isCollectedWyPlaylist(p, wyUid)).map(buildWyRow)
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
        created: created.filter((p) => !p.isFavorites).map(buildTxRow),
        collected: txPlaylists.filter((p) => p.isCollected).map(buildTxRow),
      }
    }
    if (source === 'kg') {
      const created = kgPlaylists.filter((p) => !p.isCollected)
      return {
        favCount: created[0]?.songCount ?? 0,
        favorites: created[0] ? buildKgRow(created[0], true) : null,
        created: created.slice(1).map((p) => buildKgRow(p, false)),
        collected: kgPlaylists.filter((p) => p.isCollected).map((p) => buildKgRow(p, false)),
      }
    }
    return { favCount: 0, favorites: null, created: [], collected: [] }
  }, [source, wyPlaylists, wyUid, txPlaylists, kgPlaylists])

  /*
    「我喜欢」的封面用**当前第一首歌的封面**（2026-11-03 用户要求，三个平台统一）。
    平台返回的喜欢歌单封面经常是默认图/过期图，看起来像"没封面"。
    这里只在进页面时拉一次歌单首曲，取 `meta.picUrl` 覆盖；失败就保持原封面。
  */
  const [favCover, setFavCover] = useState('')
  const favInfo = result.favorites?.info
  useEffect(() => {
    setFavCover('')
    if (!favInfo?.id || source === 'local') return
    let cancelled = false
    getListDetail(favInfo.id, source, 1)
      .then((detail) => {
        if (cancelled) return
        const pic = detail?.list?.[0]?.meta?.picUrl
        if (pic) setFavCover(pic)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [favInfo?.id, source])

  if (!result.favorites || !favCover) return result
  return {
    ...result,
    favorites: {
      ...result.favorites,
      cover: favCover,
      info: { ...result.favorites.info, img: favCover },
    },
  }
}
