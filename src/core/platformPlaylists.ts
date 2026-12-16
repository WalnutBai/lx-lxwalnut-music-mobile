import {
  addKgLikedSong,
  addTxLikedSong,
  addWyLikedSong,
  removeKgLikedSong,
  removeTxLikedSong,
  removeWyLikedSong,
  setKgLikedSongs,
  setKgSubscribedPlaylists,
  setTxLikedSongs,
  setTxSubscribedAlbums,
  removeTxSubscribedPlaylist,
  setTxSubscribedPlaylists,
  setWyFollowedArtists,
  setWyLikedSongs,
  setWySubscribedAlbums,
  setWySubscribedPlaylists,
  setWyUid,
  setWyVipType,
} from '@/store/user/action'
import { log } from '@/utils/log'
import { resetPlatformPlaylistDetail } from '@/core/songlist'
import userState, { type TxPlaylistInfo } from '@/store/user/state'
import wyUser from '@/utils/musicSdk/wy/user'
import txUser from '@/utils/musicSdk/tx/user'
import {
  getPlaylistSongs,
  getUserPlaylists as getKgUserPlaylists,
  subscribePlaylist as kgCreatePlaylist,
  unsubscribePlaylist as kgDeletePlaylist,
} from '@/utils/musicSdk/kg/utils/api'
import {
  capturePlaylistAccount,
  isCurrentPlaylistAccount,
  type PlaylistAccount,
} from './platformPlaylistSession'
import {
  playlistRequests,
  type PlaylistPlatform,
  type PlaylistRead,
} from './platformPlaylistRequests'

export const playlistPlatformName = {
  wy: 'source_real_wy',
  tx: 'source_real_tx',
  kg: 'source_real_kg',
} as const

const platforms: PlaylistPlatform[] = ['wy', 'tx', 'kg']
type LikesDelta = { ids: Array<string | number>; liked: boolean }
type InitialLikes = { version: number; changes: Map<string, boolean>; task?: Promise<void> }
const initialLikes = new Map<PlaylistPlatform, InitialLikes>()
const getInitialLikes = (account: PlaylistAccount): InitialLikes => {
  const current = initialLikes.get(account.source)
  if (current?.version === account.version) return current
  const next = { version: account.version, changes: new Map<string, boolean>() }
  initialLikes.set(account.source, next)
  return next
}

const loaded = new Map<PlaylistPlatform, Map<PlaylistRead, number>>()
const isLoaded = (account: PlaylistAccount, read: PlaylistRead) =>
  read === 'qq-created'
    ? userState.tx_playlist_account_version === account.version
    : loaded.get(account.source)?.get(read) === account.version
const markLoaded = (account: PlaylistAccount, read: PlaylistRead) => {
  let reads = loaded.get(account.source)
  if (!reads) {
    reads = new Map()
    loaded.set(account.source, reads)
  }
  reads.set(read, account.version)
}
const cookieKeys = {
  wy: 'common.wy_cookie',
  tx: 'common.tx_cookie',
  kg: 'common.kg_cookie',
} as const

const loadPlatformUserData = (source: PlaylistPlatform, startup = false) => {
  void refreshPlatformLibrary(source, startup).catch((error: unknown) => {
    log.warn('LIBRARY user_data_refresh_failed platform=' + source + ' reason=' + String(error))
  })
}

let observingAccounts = false
export const observePlatformPlaylistAccounts = () => {
  if (observingAccounts) return
  observingAccounts = true
  const versions = new Map(
    platforms.map((source) => [source, capturePlaylistAccount(source).version])
  )
  global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>) => {
    for (const source of platforms) {
      if (!keys.includes(cookieKeys[source])) continue
      const { version } = capturePlaylistAccount(source)
      const previous = versions.get(source)!
      if (previous === version) continue
      versions.set(source, version)
      playlistRequests.invalidate(source, previous)
      loaded.delete(source)
      initialLikes.delete(source)
      resetPlatformPlaylistDetail(source)
      switch (source) {
        case 'wy':
          setWyUid('')
          setWyVipType(0)
          setWyLikedSongs([])
          setWyFollowedArtists([])
          setWySubscribedAlbums([])
          setWySubscribedPlaylists([])
          break
        case 'tx':
          setTxLikedSongs([])
          setTxSubscribedAlbums([])
          userState.tx_playlist_account_version = null
          setTxSubscribedPlaylists([])
          break
        case 'kg':
          userState.kg_liked_files = null
          setKgLikedSongs([])
          setKgSubscribedPlaylists([])
          break
      }
      loadPlatformUserData(source)
    }
  })
}

export const initPlatformUserData = () => {
  observePlatformPlaylistAccounts()
  for (const source of platforms) loadPlatformUserData(source, true)
}

const refreshWyIdentity = (account: PlaylistAccount) =>
  playlistRequests.refresh(
    'wy',
    account.version,
    () => isCurrentPlaylistAccount(account),
    async () => String(await wyUser.getUid(capturePlaylistAccount('wy').cookie, 0, account)),
    (uid) => {
      markLoaded(account, 'identity')
      setWyUid(uid)
    },
    'identity'
  )

const getQQCollectedPlaylists = async (isFresh: () => boolean) => {
  const size = 30
  const collected = new Map<string, TxPlaylistInfo>()
  for (let page = 1; isFresh(); page++) {
    const { list, hasMore, total } = await txUser.getFavPlaylists(page, size)
    const before = collected.size
    for (const entry of list as TxPlaylistInfo[]) collected.set(entry.id, entry)
    if (!hasMore && !(collected.size < total)) break
    if (collected.size === before) throw new Error('获取收藏歌单失败')
  }
  return [...collected.values()]
}

const refreshQQPlaylistGroup = (account: PlaylistAccount, collected: boolean) => {
  const read = collected ? 'qq-collected' : 'qq-created'
  return playlistRequests.refresh(
    'tx',
    account.version,
    () => isCurrentPlaylistAccount(account),
    (isFresh) =>
      collected
        ? getQQCollectedPlaylists(isFresh)
        : (txUser.getUserPlaylists() as Promise<TxPlaylistInfo[]>),
    (result) => {
      const lists = result.map((p) => ({ ...p, id: 'tx__' + p.id, isCollected: collected }))
      const other = userState.tx_subscribed_playlists.filter((p) => p.isCollected !== collected)
      if (collected) markLoaded(account, read)
      else {
        userState.tx_playlist_account_version = account.version
      }
      setTxSubscribedPlaylists(collected ? [...other, ...lists] : [...lists, ...other])
    },
    read
  )
}

const refreshQQPlaylists = (account: PlaylistAccount, createdOnly: boolean, ensure = false) => {
  const read = (collected: boolean) =>
    ensure && isLoaded(account, collected ? 'qq-collected' : 'qq-created')
      ? Promise.resolve()
      : refreshQQPlaylistGroup(account, collected)
  const created = read(false)
  return createdOnly ? created : Promise.all([created, read(true)]).then(() => {})
}

export const refreshPlatformPlaylists = (
  source: PlaylistPlatform,
  account = capturePlaylistAccount(source),
  startup = false,
  ensureIdentity = false
) => {
  if (!account.cookie) return Promise.resolve()
  if (source === 'tx') return refreshQQPlaylists(account, startup)
  return playlistRequests.refresh(
    source,
    account.version,
    () => isCurrentPlaylistAccount(account),
    async (isFresh) => {
      if (source === 'wy') {
        if (!ensureIdentity || !isLoaded(account, 'identity')) await refreshWyIdentity(account)
        if (!isFresh()) return
        const lists = await wyUser.getUserPlaylists(
          userState.wy_uid,
          capturePlaylistAccount(source).cookie
        )
        return () => setWySubscribedPlaylists(lists)
      }
      const result = await getKgUserPlaylists(capturePlaylistAccount(source).cookie)
      if (!result.success || !result.data) throw new Error(result.message)
      const lists = [...result.data.createdList, ...result.data.collectedList].map((p) => ({
        ...p,
        id: p.id || 'kg_' + p.listid,
      }))
      return () => setKgSubscribedPlaylists(lists)
    },
    (apply) => {
      if (!apply) return
      markLoaded(account, 'playlists')
      apply()
    },
    'playlists'
  )
}

export const arePlatformPlaylistsReady = (account: PlaylistAccount, createdOnly = true) =>
  Boolean(account.cookie) &&
  isCurrentPlaylistAccount(account) &&
  (account.source === 'tx'
    ? isLoaded(account, 'qq-created') && (createdOnly || isLoaded(account, 'qq-collected'))
    : isLoaded(account, 'playlists'))

export const isOwnFavoriteList = (account: PlaylistAccount, listId?: string) => {
  if (!listId?.startsWith(`${account.source}__`) || !arePlatformPlaylistsReady(account))
    return false
  const id = listId.slice(account.source.length + 2)
  switch (account.source) {
    case 'wy':
      return userState.wy_subscribed_playlists.some(
        (p) =>
          String(p.id) === id &&
          String(p.userId) === String(userState.wy_uid) &&
          !p.subscribed &&
          Number(p.specialType) === 5
      )
    case 'tx':
      return userState.tx_subscribed_playlists.some(
        (p) => p.id.replace(/^tx__/, '') === id && Number(p.dirid) === 201 && !p.isCollected
      )
    case 'kg':
      return userState.kg_subscribed_playlists.some(
        (p) => (String(p.id) === id || String(p.listid) === id) && p.isFavorites && !p.isCollected
      )
  }
}

export const ensurePlatformPlaylists = (
  source: PlaylistPlatform,
  createdOnly = false,
  account = capturePlaylistAccount(source)
) => {
  if (!account.cookie || !isCurrentPlaylistAccount(account)) return Promise.resolve()
  if (source === 'tx') return refreshQQPlaylists(account, createdOnly, true)
  if (isLoaded(account, 'playlists')) return Promise.resolve()
  return refreshPlatformPlaylists(source, account, false, true)
}

export const refreshPlatformFavoriteSongs = (account: PlaylistAccount, ensureIdentity = false) => {
  if (!isCurrentPlaylistAccount(account)) return Promise.resolve()
  const { source, version } = account
  const initial = !isLoaded(account, 'likes') ? getInitialLikes(account) : undefined
  if (initial?.task) return initial.task
  const task = playlistRequests.refresh(
    source,
    version,
    () => isCurrentPlaylistAccount(account),
    async (isFresh) => {
      const ids: string[] = []
      if (source === 'wy') {
        if (!ensureIdentity || !isLoaded(account, 'identity')) await refreshWyIdentity(account)
        if (!isFresh()) return []
        return wyUser.getLikedSongList(userState.wy_uid, capturePlaylistAccount(source).cookie)
      }
      if (source === 'tx') {
        const seen = new Set<string>()
        let begin = 0
        let total: number | undefined
        while (isFresh()) {
          const { list, hasMore, total: pageTotal } = await txUser.getFavSongs(begin, 100)
          if (total !== undefined && pageTotal !== undefined && pageTotal !== total)
            throw new Error('获取喜欢歌曲失败：读取时歌单发生变化')
          total ??= pageTotal
          begin += list.length
          for (const song of list) seen.add(song.mid)
          if (seen.size !== begin || (total !== undefined && begin > total))
            throw new Error('获取喜欢歌曲失败：服务端返回了重复或不一致的结果')
          if (!hasMore && (total === undefined || begin === total)) break
          if (!list.length) throw new Error('获取喜欢歌曲失败：分页不完整')
        }
        return [...seen]
      }

      const favorite = userState.kg_subscribed_playlists.find(
        (p) => p.isFavorites && !p.isCollected
      )
      const files = new Map<string, number>()
      if (favorite) {
        const size = 500
        const { cookie } = capturePlaylistAccount(source)
        for (let page = 1; isFresh(); page++) {
          const result = await getPlaylistSongs(cookie, String(favorite.id), page, size)
          if (!result.success || !result.data) throw new Error(result.message)
          const { list } = result.data
          for (const song of list) {
            const id = song.hash || song.songmid || song.audio_id
            if (id) ids.push(String(id))
            const fileId = Number(song.fileId)
            if (Number.isSafeInteger(fileId) && fileId > 0) {
              for (const key of [song.hash, song.songmid, song.audio_id]) {
                if (key) files.set(String(key).toLowerCase(), fileId)
              }
            }
          }
          if (list.length < size) break
        }
      }
      return {
        ids,
        fileIds: favorite && { accountVersion: version, listId: String(favorite.id), ids: files },
      }
    },
    (result) => {
      const list = Array.isArray(result) ? result : result.ids
      const files = Array.isArray(result) ? undefined : result.fileIds
      let ids = list
      if (initial?.changes.size) {
        const merged = new Set(list.map(String))
        for (const [id, liked] of initial.changes) {
          if (liked) merged.add(id)
          else {
            merged.delete(id)
            const fileId = files?.ids.get(id.toLowerCase())
            if (fileId && files) {
              for (const [key, current] of files.ids) {
                if (current === fileId) files.ids.delete(key)
              }
            }
          }
        }
        ids = [...merged]
      }
      if (initialLikes.get(source) === initial) initialLikes.delete(source)
      markLoaded(account, 'likes')
      if (source === 'kg') userState.kg_liked_files = files ?? null
      const setLikes = { wy: setWyLikedSongs, tx: setTxLikedSongs, kg: setKgLikedSongs }[source]
      setLikes(ids)
    },
    'likes'
  )
  if (!initial) return task
  initial.task = task.finally(() => {
    initial.task = undefined
  })
  return initial.task
}

export const refreshPlatformAlbums = (
  source: 'wy' | 'tx',
  account = capturePlaylistAccount(source)
) => {
  if (!account.cookie) return Promise.resolve()
  return playlistRequests.refresh(
    source,
    account.version,
    () => isCurrentPlaylistAccount(account),
    () => (source === 'wy' ? wyUser.getAllSubAlbumList(account) : txUser.getAllFavAlbums()),
    (albums) => {
      markLoaded(account, 'albums')
      if (source === 'wy') setWySubscribedAlbums(albums)
      else setTxSubscribedAlbums(albums)
    },
    'albums'
  )
}

export const refreshPlatformArtists = (account = capturePlaylistAccount('wy')) => {
  if (!account.cookie) return Promise.resolve()
  return playlistRequests.refresh(
    'wy',
    account.version,
    () => isCurrentPlaylistAccount(account),
    () => wyUser.getAllSublist(account),
    (artists) => {
      markLoaded(account, 'artists')
      const counts = new Map(userState.wy_followed_artists.map((a) => [String(a.id), a.songNum]))
      setWyFollowedArtists(
        artists.map((artist: (typeof userState.wy_followed_artists)[number]) => {
          const songNum = counts.get(String(artist.id))
          return songNum === undefined ? artist : { ...artist, songNum }
        })
      )
    },
    'artists'
  )
}

export const refreshPlatformLibrary = (source: PlaylistPlatform, startup = false) => {
  const account = capturePlaylistAccount(source)
  if (!account.cookie) return Promise.resolve()
  const playlists = refreshPlatformPlaylists(source, account, startup)
  if (source === 'kg') return playlists.then(() => refreshPlatformFavoriteSongs(account))
  const requests = [
    playlists,
    refreshPlatformFavoriteSongs(account),
    refreshPlatformAlbums(source, account),
  ]
  if (source === 'wy') requests.push(refreshPlatformArtists(account))
  return Promise.all(requests).then(() => {})
}

export const ensurePlatformLibrary = (source: PlaylistPlatform) => {
  const account = capturePlaylistAccount(source)
  if (!account.cookie) return Promise.resolve()
  const playlists = ensurePlatformPlaylists(source, false, account)
  const ensureLikes = () => {
    if (!isLoaded(account, 'likes')) return refreshPlatformFavoriteSongs(account, true)
  }
  if (source === 'kg') return playlists.then(ensureLikes)
  const requests = [playlists, ensureLikes()]
  if (!isLoaded(account, 'albums')) requests.push(refreshPlatformAlbums(source, account))
  if (source === 'wy' && !isLoaded(account, 'artists'))
    requests.push(refreshPlatformArtists(account))
  return Promise.all(requests).then(() => {})
}

export const arePlatformLikesReady = (account: PlaylistAccount) =>
  isLoaded(account, 'likes') && isCurrentPlaylistAccount(account)

export const ensurePlatformLikes = async (account: PlaylistAccount) => {
  if (!arePlatformLikesReady(account) && isCurrentPlaylistAccount(account)) {
    if (account.source === 'kg') await ensurePlatformPlaylists('kg', false, account)
    await refreshPlatformFavoriteSongs(account)
  }
  if (!isCurrentPlaylistAccount(account)) return false
  if (!arePlatformLikesReady(account)) throw new Error('无法读取当前账号的喜欢歌曲')
  return true
}

export const commitPlatformWrite = (
  account: PlaylistAccount,
  read: PlaylistRead | PlaylistRead[],
  apply?: () => void
) => {
  if (!isCurrentPlaylistAccount(account)) return false
  for (const key of Array.isArray(read) ? read : [read]) {
    if (key === 'likes') initialLikes.delete(account.source)
    playlistRequests.invalidate(account.source, account.version, key)
    if (account.source === 'tx' && key === 'playlists') {
      playlistRequests.invalidate('tx', account.version, 'qq-created')
      playlistRequests.invalidate('tx', account.version, 'qq-collected')
    }
  }
  apply?.()
  return true
}

export const commitPlaylistWrite = (account: PlaylistAccount, apply?: () => void) =>
  commitPlatformWrite(account, 'playlists', apply)

const applyLikedSongs = (account: PlaylistAccount, { ids, liked }: LikesDelta) => {
  const initial = isLoaded(account, 'likes') ? undefined : getInitialLikes(account)
  if (!initial) playlistRequests.invalidate(account.source, account.version, 'likes')
  const apply = {
    wy: liked ? addWyLikedSong : removeWyLikedSong,
    tx: liked ? addTxLikedSong : removeTxLikedSong,
    kg: liked ? addKgLikedSong : removeKgLikedSong,
  }[account.source]
  for (const id of ids) {
    const key = String(id)
    if (!key) continue
    initial?.changes.set(key, liked)
    apply(key)
  }
}

export const commitPlatformLikeWrite = (
  account: PlaylistAccount,
  ids: LikesDelta['ids'],
  liked: boolean,
  apply?: () => void
) => {
  if (!isCurrentPlaylistAccount(account)) return false
  applyLikedSongs(account, { ids, liked })
  apply?.()
  global.app_event.playlist_tracks_committed(account.source, account.version)
  return true
}

export const commitPlatformTracksWrite = (
  account: PlaylistAccount,
  isLikes: boolean,
  apply?: () => void,
  {
    likes,
    likesStateIncomplete = false,
  }: { likes?: LikesDelta; likesStateIncomplete?: boolean } = {}
) =>
  commitPlatformWrite(
    account,
    isLikes && likesStateIncomplete ? ['playlists', 'likes'] : 'playlists',
    () => {
      if (isLikes && likesStateIncomplete) loaded.get(account.source)?.delete('likes')
      if (isLikes && likes?.ids.length) applyLikedSongs(account, likes)
      apply?.()
      global.app_event.playlist_tracks_committed(account.source, account.version)
    }
  )

export const removePlatformPlaylistFromStore = (
  source: PlaylistPlatform,
  id: string | number,
  isCollected: boolean
) => {
  const key = String(id).replace(/^tx__/, '')
  switch (source) {
    case 'wy':
      setWySubscribedPlaylists(
        userState.wy_subscribed_playlists.filter((p) => String(p.id) !== key)
      )
      break
    case 'tx':
      removeTxSubscribedPlaylist(key, isCollected)
      break
    case 'kg':
      setKgSubscribedPlaylists(
        userState.kg_subscribed_playlists.filter((p) => String(p.id) !== key)
      )
      break
  }
}

export const createPlatformPlaylist = async (
  account: PlaylistAccount,
  name: string,
  onRefreshError: (error: unknown) => void
) => {
  if (!isCurrentPlaylistAccount(account)) return false
  const { source } = account
  if (source === 'wy') {
    await wyUser.createPlaylist(name, undefined, account)
  } else if (source === 'tx') {
    await txUser.createPlaylist(name)
  } else {
    const { cookie } = capturePlaylistAccount(source)
    const userid = Number(/(?:^|;\s*)(?:userid|KugooID)=([^;]+)/.exec(cookie)?.[1] ?? 0)
    if (!userid) throw new Error('酷狗 Cookie 缺少用户 ID')
    const result = await kgCreatePlaylist(cookie, {
      name,
      list_create_userid: userid,
      list_create_listid: Date.now(),
      type: 0,
    })
    if (!result.success) throw new Error(result.message)
  }
  if (!commitPlaylistWrite(account)) return false
  void refreshPlatformPlaylists(source, account).catch((error) => {
    if (isCurrentPlaylistAccount(account)) onRefreshError(error)
  })
  return true
}

export const deletePlatformPlaylist = async (
  account: PlaylistAccount,
  entry: { id: string | number; dirid?: number; listid?: number },
  collected: boolean
) => {
  if (!isCurrentPlaylistAccount(account)) return false
  const { source } = account
  const id = String(entry.id).replace(/^tx__/, '')
  if (source === 'wy') {
    if (collected) await wyUser.subPlaylist(id, false, account)
    else await wyUser.deletePlaylist(id, account)
  } else if (source === 'tx') {
    if (collected) await txUser.favPlaylist(id, false)
    else {
      const dirid = Number(entry.dirid)
      if (!Number.isFinite(dirid) || dirid <= 0) throw new Error('歌单缺少 QQ 目录 ID')
      await txUser.deletePlaylist(dirid)
    }
  } else {
    const result = await kgDeletePlaylist(
      capturePlaylistAccount(source).cookie,
      Number(entry.listid)
    )
    if (!result.success) throw new Error(result.message)
  }
  return commitPlaylistWrite(account, () => removePlatformPlaylistFromStore(source, id, collected))
}
