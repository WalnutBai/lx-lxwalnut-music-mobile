import { useEffect, useMemo, useState } from 'react'
import { getListDetail } from '@/core/songlist'
import { useSettingValue } from '@/store/setting/hook'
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

export interface PlatformUserData {
  favCount: number
  favorites: PlatformPlaylistRow | null
  created: PlatformPlaylistRow[]
  collected: PlatformPlaylistRow[]
}

const toSongCount = (playlist: any): number => {
  for (const key of ['trackCount', 'songCount']) {
    const value = Number(playlist?.[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return 0
}

const buildWyRow = (p: SubscribedPlaylistInfo): PlatformPlaylistRow => {
  const songCount = toSongCount(p)
  return {
    id: String(p.id),
    name: p.name,
    cover: p.coverImgUrl,
    songCount,
    info: {
      id: String(p.id),
      name: p.name,
      author: '',
      img: p.coverImgUrl,
      play_count: '',
      desc: p.description,
      source: 'wy',
      userId: p.userId,
      total: songCount,
    },
  }
}

const buildTxRow = (p: TxPlaylistInfo): PlatformPlaylistRow => {
  const songCount = toSongCount(p)
  return {
    id: String(p.id).replace(/^tx__/, ''),
    name: p.name,
    cover: p.cover,
    songCount,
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
      total: songCount,
    },
  }
}

const buildKgRow = (p: KgPlaylistInfo, isFavorites: boolean): PlatformPlaylistRow => {
  const songCount = toSongCount(p)
  return {
    id: String(p.id),
    name: p.name,
    cover: p.cover,
    songCount,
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
      total: songCount,
      isFavorites,
    },
  }
}

export const usePlatformUserData = (source: MyPageSource): PlatformUserData => {
  const wyPlaylists = useWySubscribedPlaylists()
  const wyUid = useWyUid()
  const txPlaylists = useTxSubscribedPlaylists()
  const kgPlaylists = useKgSubscribedPlaylists()
  const wyCookie = useSettingValue('common.wy_cookie')
  const txCookie = useSettingValue('common.tx_cookie')
  const kgCookie = useSettingValue('common.kg_cookie')

  const result = useMemo(() => {
    const activeCookie =
      source === 'wy' ? wyCookie : source === 'tx' ? txCookie : source === 'kg' ? kgCookie : ''
    if (source !== 'local' && !activeCookie) {
      return { favCount: 0, favorites: null, created: [], collected: [] }
    }
    if (source === 'wy') {
      const liked = wyPlaylists.find((p) => p.name.endsWith('喜欢的音乐'))
      const created = wyPlaylists
        .filter(
          (p) => !isCollectedWyPlaylist(p, wyUid) && (!liked || String(p.id) !== String(liked.id))
        )
        .map(buildWyRow)
      const collected = wyPlaylists.filter((p) => isCollectedWyPlaylist(p, wyUid)).map(buildWyRow)
      const favCount = toSongCount(liked)
      return {
        favCount,
        favorites: liked ? buildWyRow(liked) : null,
        created,
        collected,
      }
    }
    if (source === 'tx') {
      const created = txPlaylists.filter((p) => !p.isCollected)
      const favorites = created.find((p) => p.isFavorites)
      const favCount = toSongCount(favorites)
      return {
        favCount,
        favorites: favorites ? buildTxRow(favorites) : null,
        created: created.filter((p) => p !== favorites).map(buildTxRow),
        collected: txPlaylists.filter((p) => p.isCollected).map(buildTxRow),
      }
    }
    if (source === 'kg') {
      const created = kgPlaylists.filter((p) => !p.isCollected)
      const favorites =
        created.find((p) => (p as { isFavorites?: boolean }).isFavorites) ?? created[0]
      const favCount = toSongCount(favorites)
      return {
        favCount,
        favorites: favorites ? buildKgRow(favorites, true) : null,
        created: created.filter((p) => p !== favorites).map((p) => buildKgRow(p, false)),
        collected: kgPlaylists.filter((p) => p.isCollected).map((p) => buildKgRow(p, false)),
      }
    }
    return { favCount: 0, favorites: null, created: [], collected: [] }
  }, [source, wyPlaylists, wyUid, txPlaylists, kgPlaylists, wyCookie, txCookie, kgCookie])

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

  return useMemo(() => {
    if (!result.favorites || !favCover) return result
    return {
      ...result,
      favorites: {
        ...result.favorites,
        cover: favCover,
        info: { ...result.favorites.info, img: favCover },
      },
    }
  }, [result, favCover])
}
