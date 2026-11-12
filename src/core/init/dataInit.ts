import { init as musicSdkInit } from '@/utils/musicSdk'
import { getUserLists, setUserList } from '@/core/list'
import { setNavActiveId, updateSetting } from '../common'
import { getViewPrevState } from '@/utils/data'
import { bootLog } from '@/utils/bootLog'
import { getDislikeInfo, setDislikeInfo } from '@/core/dislikeList'
import { unlink } from '@/utils/fs'
import { ensurePersistedAvatar } from '@/core/localAvatar'
import { TEMP_FILE_PATH } from '@/utils/tools'
import wyUserApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import { getUserPlaylists as getKgUserPlaylists } from '@/utils/musicSdk/kg/utils/api'
import {
  setWyFollowedArtists,
  setWyLikedSongs,
  setWySubscribedAlbums,
  setWySubscribedPlaylists,
  setWyUid,
  setTxLikedSongs,
  setTxSubscribedPlaylists,
  setTxSubscribedAlbums,
  setKgSubscribedPlaylists,
  setKgLikedSongs,
} from '@/store/user/action.ts'
import { getDownloadTasks } from '@/utils/data/download.ts'
import { preloadHomeFeeds, visibleFeedSources, type FeedSource } from '@/screens/Home/Vertical/homeFeed'
import downloadActions from '@/store/download/action'
import { userLists } from '@/utils/listManage'
import { saveUserList } from '@/utils/data'

const REC_LIST_PREFIX = 'rec_'
const ALBUM_LIST_MARK = '_album_'

const isGeneratedList = (list: LX.List.UserListInfo): boolean =>
  list.id.startsWith(REC_LIST_PREFIX) ||
  (list.id.includes(ALBUM_LIST_MARK) && !!list.source && !!list.sourceListId)

const migrateRecListOrigins = async (): Promise<{ migrated: number; remaining: number }> => {
  let migrated = 0
  for (const list of userLists) {
    if (!isGeneratedList(list)) continue
    if (list.origin !== 'created') continue
    list.origin = 'collected'
    migrated++
  }
  if (migrated > 0) await saveUserList(userLists)
  const remaining = userLists.filter(
    (list) => isGeneratedList(list) && list.origin === 'created'
  ).length
  return { migrated, remaining }
}

export default async (appSetting: LX.AppSetting) => {
  void musicSdkInit()
  // Started first, awaited before the home screen is pushed: the feed must be in memory
  // before the first render, not read on mount.
  const savedFeedSource = appSetting['common.homeFeedSource'] as FeedSource
  const initialFeedSource = (() => {
    const visible = visibleFeedSources()
    return visible.some((item) => item.id === savedFeedSource)
      ? savedFeedSource
      : visible[0]?.id
  })()
  const homeFeedPreload = preloadHomeFeeds(initialFeedSource)
  bootLog('User list init...')
  setUserList(await getUserLists())
  setDislikeInfo(await getDislikeInfo())
  bootLog('User list inited.')

  const recOrigins = await migrateRecListOrigins()
  bootLog(`List origins migrated. count=${recOrigins.migrated} left=${recOrigins.remaining}`)

  bootLog('Download tasks init...')
  const savedTasks = await getDownloadTasks()
  downloadActions.setTasks(savedTasks)
  bootLog('Download tasks inited.')

  const wy_cookie = appSetting['common.wy_cookie']
  if (wy_cookie) {
    bootLog('Wy like list init...')
    wyUserApi
      .getUid(wy_cookie)
      .then((uid) => {
        setWyUid(uid)
        wyUserApi.getLikedSongList(uid, wy_cookie).then((ids) => {
          setWyLikedSongs(ids)
          bootLog('Wy like list inited.')
        })
        wyUserApi
          .getAllSublist()
          .then((artists) => {
            setWyFollowedArtists(artists)
            bootLog('Wy followed artists inited.')
          })
          .catch((err) => {
            bootLog(`Wy followed artists init failed: ${err.message}`)
          })
        wyUserApi
          .getAllSubAlbumList()
          .then((albums) => {
            setWySubscribedAlbums(albums)
            bootLog('Wy liked albums inited.')
          })
          .catch((err) => {
            bootLog(`Wy liked albums init failed: ${err.message}`)
          })
        wyUserApi
          .getUserPlaylists(uid, wy_cookie)
          .then((playlists) => {
            setWySubscribedPlaylists(playlists)
            bootLog('Wy subscribed playlists inited.')
          })
          .catch((err) => {
            bootLog(`Wy subscribed playlists init failed: ${err.message}`)
          })
      })
      .catch((err) => {
        bootLog(`Wy like list init failed: ${err.message}`)
      })
  }

  const tx_cookie = appSetting['common.tx_cookie']
  if (tx_cookie) {
    bootLog('Tx like list init...')
    ;(async () => {
      try {
        const allLikedMids: string[] = []
        let page = 1
        const pageSize = 100
        let hasMore = true

        while (hasMore) {
          const result = await txUserApi.getFavSongs(page, pageSize)
          if (result.list && result.list.length > 0) {
            allLikedMids.push(...result.list.map((song: any) => song.mid))
          }
          hasMore = result.hasMore
          page++
        }

        setTxLikedSongs(allLikedMids)
        bootLog(`Tx like list inited. (${allLikedMids.length} songs)`)
      } catch (err: any) {
        bootLog(`Tx like list init failed: ${err.message}`)
      }
    })()

    bootLog('Tx playlists init...')
    txUserApi
      .getUserPlaylists()
      .then((playlists) => {
        const formattedPlaylists = playlists.map((p: any) => ({
          id: `tx__${p.id}`,
          name: p.name,
          cover: p.cover,
          songCount: p.songCount,
          creator: { nickname: 'QQ音乐' },
          dirid: p.dirid,
          tid: p.tid,
          desc: p.desc,
          isFavorites: p.isFavorites,
          isCollected: p.isCollected,
        }))
        setTxSubscribedPlaylists(formattedPlaylists)
        bootLog('Tx playlists inited.')
      })
      .catch((err) => {
        bootLog(`Tx playlists init failed: ${err.message}`)
      })

    bootLog('Tx subscribed albums init...')
    txUserApi
      .getAllFavAlbums()
      .then((albums) => {
        setTxSubscribedAlbums(albums)
        bootLog(`Tx subscribed albums inited. (${albums.length} albums)`)
      })
      .catch((err) => {
        bootLog(`Tx subscribed albums init failed: ${err.message}`)
      })
  }

  const kg_cookie = appSetting['common.kg_cookie']
  if (kg_cookie) {
    bootLog('Kg playlists init...')
    getKgUserPlaylists(kg_cookie)
      .then(async (result) => {
        if (result.success && result.data) {
          const allPlaylists = [
            ...(result.data.createdList || []),
            ...(result.data.collectedList || []),
          ]
          const formattedPlaylists = allPlaylists.map((p: any) => ({
            id: p.id || `kg_${p.listid}`,
            listid: p.listid,
            name: p.name,
            cover: p.cover,
            songCount: p.songCount,
            desc: p.desc,
            isCollected: p.isCollected || false,
          }))
          setKgSubscribedPlaylists(formattedPlaylists)
          bootLog('Kg playlists inited.')

          const favoritesPlaylist = result.data.createdList.find((p: any) => p.isFavorites)
          if (favoritesPlaylist) {
            bootLog('Kg like list init...')
            try {
              const { getUserPlaylists, getPlaylistSongs } = await import(
                '@/utils/musicSdk/kg/utils/api'
              )
              const allLikedIds: string[] = []
              let page = 1
              const pageSize = 500
              let hasMore = true

              while (hasMore) {
                const songsResult = await getPlaylistSongs(
                  kg_cookie,
                  favoritesPlaylist.id,
                  page,
                  pageSize
                )
                if (songsResult.success && songsResult.data?.list?.length) {
                  for (const song of songsResult.data.list) {
                    const songId = song.hash || song.songmid || song.audio_id
                    if (songId) {
                      allLikedIds.push(String(songId))
                    }
                  }
                  hasMore = songsResult.data.list.length === pageSize
                  page++
                } else {
                  hasMore = false
                }
              }

              setKgLikedSongs(allLikedIds)
              bootLog(`Kg like list inited. (${allLikedIds.length} songs)`)
            } catch (err: any) {
              bootLog(`Kg like list init failed: ${err.message}`)
            }
          }
        }
      })
      .catch((err) => {
        bootLog(`Kg playlists init failed: ${err.message}`)
      })
  }

  await homeFeedPreload
  bootLog('Home feed snapshots preloaded.')

  setNavActiveId((await getViewPrevState()).id)
  const avatarPath = appSetting['my_page.localUserAvatar']
  if (avatarPath) {
    const persistedAvatar = await ensurePersistedAvatar(avatarPath)
    if (persistedAvatar !== avatarPath) {
      updateSetting({ 'my_page.localUserAvatar': persistedAvatar })
      bootLog(`Local avatar persisted. (${persistedAvatar ? 'migrated' : 'dropped dead path'})`)
    }
  }
  void unlink(TEMP_FILE_PATH)
}
