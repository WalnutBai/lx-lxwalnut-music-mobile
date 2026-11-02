import playerState from '@/store/player/state'
import { prefetch } from '@/components/common/ImageBackground'
import { setBgPic } from '@/core/common'
import { setSystemBarsVisibility } from '@/utils/nativeModules/utils'
import wyUserApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import {
  setWyFollowedArtists,
  setWyLikedSongs,
  setWySubscribedAlbums,
  setWySubscribedPlaylists,
  setWyUid,
  setTxLikedSongs,
  setTxSubscribedAlbums,
  setKgLikedSongs,
  setKgSubscribedPlaylists,
} from '@/store/user/action'
import { getUserPlaylists, getPlaylistSongs } from '@/utils/musicSdk/kg/utils/api'
import { toast } from '@/utils/tools'
import listState from '@/store/list/state'
import syncSourceList, { getSourceListIdentity } from '@/core/syncSourceList'
import { log } from '@/utils/log'

const formatUri = <T extends string | null>(url: T) => {
  return typeof url == 'string' && url.startsWith('/') ? `file://${url}` : url
}

export default async (setting: LX.AppSetting) => {
  let pic = playerState.musicInfo.pic
  const readFlag = (s: Partial<LX.AppSetting>, key: string) =>
    (s as unknown as Record<string, unknown>)[key] === true
  let globalDynamicBg = readFlag(setting, 'theme.dynamicBg')
  let pageDynamicBg = readFlag(setting, 'playDetail.bgDynamic')
  let isDynamicBg = globalDynamicBg || pageDynamicBg
  const handleUpdatePic = (pic: string) => {
    if (!pic) return
    const picUrl = formatUri(pic)
    void prefetch(picUrl).then(() => {
      if (pic != playerState.musicInfo.pic || !isDynamicBg) return
      setBgPic(picUrl)
    })
  }
  const handlePicUpdate = () => {
    if (playerState.musicInfo.pic && playerState.musicInfo.pic != playerState.loadErrorPicUrl) {
      pic = playerState.musicInfo.pic
      if (!isDynamicBg) return
      handleUpdatePic(pic)
    }
  }
  const handleConfigUpdate = (
    keys: Array<keyof LX.AppSetting>,
    setting: Partial<LX.AppSetting>
  ) => {
    const touchedGlobal = keys.includes('theme.dynamicBg')
    const touchedPage = keys.includes('playDetail.bgDynamic' as keyof LX.AppSetting)
    if (!touchedGlobal && !touchedPage) return
    if (touchedGlobal) globalDynamicBg = setting['theme.dynamicBg'] === true
    if (touchedPage) pageDynamicBg = readFlag(setting, 'playDetail.bgDynamic')
    const next = globalDynamicBg || pageDynamicBg
    if (next === isDynamicBg) return
    isDynamicBg = next
    if (isDynamicBg) {
      if (pic) handleUpdatePic(pic)
    } else setBgPic(null)
  }

  const handleWyCookieUpdate = (
    keys: Array<keyof LX.AppSetting>,
    setting: Partial<LX.AppSetting>
  ) => {
    if (!keys.includes('common.wy_cookie')) return
    const cookie = setting['common.wy_cookie']
    if (cookie) {
      console.log('REFRESH_PLATFORM_DATA platform=wy event=start')
      wyUserApi
        .getUid(cookie)
        .then((uid) =>
          Promise.all([
            Promise.resolve(uid),
            wyUserApi.getLikedSongList(uid, cookie),
            wyUserApi.getAllSublist(),
            wyUserApi.getAllSubAlbumList(),
            wyUserApi.getUserPlaylists(uid, cookie),
          ])
        )
        .then(([uid, likedIds, followedArtists, subscribedAlbums, subscribedPlaylists]) => {
          setWyUid(uid)
          setWyLikedSongs(likedIds)
          setWyFollowedArtists(followedArtists)
          setWySubscribedAlbums(subscribedAlbums)
          setWySubscribedPlaylists(subscribedPlaylists)
        })
        .catch((err: any) => {
          log.error(`APP user_data_init_failed platform=wy stage=fetch reason=${err?.message ?? 'unknown'}`)
        })
    } else {
    }
  }

  const handleTxCookieUpdate = async (
    keys: Array<keyof LX.AppSetting>,
    setting: Partial<LX.AppSetting>
  ) => {
    if (!keys.includes('common.tx_cookie')) return
    const cookie = setting['common.tx_cookie']
    if (cookie) {
      console.log('REFRESH_PLATFORM_DATA platform=tx event=start')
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
        console.log(`REFRESH_PLATFORM_DATA platform=tx event=liked_songs_loaded count=${allLikedMids.length}`)
      } catch (err: any) {
        toast(`QQ音乐数据获取失败: ${err.message}`)
      }

      try {
        const albums = await txUserApi.getAllFavAlbums()
        setTxSubscribedAlbums(albums)
        console.log(`REFRESH_PLATFORM_DATA platform=tx event=favorite_albums_loaded count=${albums.length}`)
      } catch (err: any) {
        console.log(`REFRESH_PLATFORM_DATA platform=tx event=favorite_albums_failed error=${err.message}`)
      }
    } else {
      setTxLikedSongs([])
      setTxSubscribedAlbums([])
    }
  }

  const handleKgCookieUpdate = async (
    keys: Array<keyof LX.AppSetting>,
    setting: Partial<LX.AppSetting>
  ) => {
    if (!keys.includes('common.kg_cookie')) return
    const cookie = setting['common.kg_cookie']
    if (cookie) {
      console.log('REFRESH_PLATFORM_DATA platform=kg event=start')
      try {
        const playlistsResult = await getUserPlaylists(cookie)
        if (!playlistsResult.success || !playlistsResult.data) {
          console.log('REFRESH_PLATFORM_DATA platform=kg event=playlist_failed')
          return
        }
        const allPlaylists = [
          ...playlistsResult.data.createdList,
          ...playlistsResult.data.collectedList,
        ]
        setKgSubscribedPlaylists(
          allPlaylists.map((playlist) => ({
            id: playlist.id || `kg_${playlist.listid}`,
            listid: playlist.listid,
            name: playlist.name,
            cover: playlist.cover,
            songCount: playlist.songCount,
            desc: playlist.desc,
            isCollected: playlist.isCollected || false,
          }))
        )

        const favoritesPlaylist = playlistsResult.data.createdList.find((playlist) =>
          Boolean(playlist.isFavorites)
        )
        if (!favoritesPlaylist) {
          console.log('REFRESH_PLATFORM_DATA platform=kg event=favorite_playlist_missing')
          setKgLikedSongs([])
          return
        }

        const allLikedIds: string[] = []
        let page = 1
        const pageSize = 500
        let hasMore = true

        while (hasMore) {
          const songsResult = await getPlaylistSongs(cookie, favoritesPlaylist.id, page, pageSize)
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
        console.log(`REFRESH_PLATFORM_DATA platform=kg event=liked_songs_loaded count=${allLikedIds.length}`)
      } catch (err: any) {
        toast(`酷狗数据获取失败: ${err.message}`)
      }
    } else {
      setKgLikedSongs([])
    }
  }

  const handleLogSettingUpdate = (
    keys: Array<keyof LX.AppSetting>,
    setting: Partial<LX.AppSetting>
  ) => {
    if (keys.includes('common.isEnableLog')) global.lx.isEnableLog = setting['common.isEnableLog']!
    if (keys.includes('common.isEnableAccountLog')) global.lx.isEnableAccountLog = setting['common.isEnableAccountLog']!
    if (keys.includes('common.isEnablePlayerLog')) global.lx.isEnablePlayerLog = setting['common.isEnablePlayerLog']!
    if (keys.includes('common.isEnableSearchLog')) global.lx.isEnableSearchLog = setting['common.isEnableSearchLog']!
    if (keys.includes('common.isEnableSyncLog')) global.lx.isEnableSyncLog = setting['common.isEnableSyncLog']!
    if (keys.includes('common.isEnableXiaoaiLog')) global.lx.isEnableXiaoaiLog = setting['common.isEnableXiaoaiLog']!
  }

  let hideNavigationBar = setting['common.hideNavigationBar'] === true
  let hideStatusBar = setting['common.hideStatusBar'] === true
  const applySystemBars = () => setSystemBarsVisibility(hideNavigationBar, hideStatusBar)
  const handleSystemBarsUpdate = (
    keys: Array<keyof LX.AppSetting>,
    settings: Partial<LX.AppSetting>
  ) => {
    if (keys.includes('common.hideNavigationBar')) {
      hideNavigationBar = settings['common.hideNavigationBar'] === true
    }
    if (keys.includes('common.hideStatusBar')) {
      hideStatusBar = settings['common.hideStatusBar'] === true
    }
    if (keys.includes('common.hideNavigationBar') || keys.includes('common.hideStatusBar'))
      applySystemBars()
  }

  handlePicUpdate()
  global.state_event.on('playerMusicInfoChanged', handlePicUpdate)
  global.state_event.on('configUpdated', handleConfigUpdate)
  global.state_event.on('configUpdated', handleWyCookieUpdate)
  global.state_event.on('configUpdated', handleTxCookieUpdate)
  global.state_event.on('configUpdated', handleKgCookieUpdate)
  global.state_event.on('configUpdated', handleSystemBarsUpdate)

  const refreshingPlaylists = new Set<string>()
  const handlePlaylistUpdated = ({ source, listId }: { source: string; listId: string }) => {
    if (!['wy', 'tx', 'kg'].includes(source)) return
    const target = listState.userList.find(
      (list) =>
        list.source === source &&
        getSourceListIdentity(source, list.sourceListId || '') ===
          getSourceListIdentity(source, listId)
    )
    if (!target || refreshingPlaylists.has(target.id)) return
    refreshingPlaylists.add(target.id)
    void syncSourceList(target)
      .catch((error: unknown) => {
        log.error(
          `APP playlist_sync_failed stage=sync id=${target.id} source=${source} reason=${error instanceof Error ? error.message : String(error)}`
        )
      })
      .finally(() => refreshingPlaylists.delete(target.id))
  }
  global.app_event.on('playlist_updated', handlePlaylistUpdated)
}
