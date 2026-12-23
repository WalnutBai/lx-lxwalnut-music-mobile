import playerState from '@/store/player/state'
import { prefetch } from '@/components/common/ImageBackground'
import { setBgPic } from '@/core/common'
import { setSystemBarsVisibility, setImmersiveFullscreen } from '@/utils/nativeModules/utils'
import { initPlatformUserData } from '@/core/platformPlaylists'

import listState from '@/store/list/state'
import { getListMusics, overwriteListMusics } from '@/core/list'
import {
  applyPlaylistTrackChanges,
  isSameWrittenPlaylist,
  recordPlaylistTrackChanges,
  type PlaylistTrackChanges,
} from '@/core/playlistTrackChanges'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import { log } from '@/utils/log'
import musicRecognition from '@/utils/nativeModules/musicRecognition'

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

  let hideNavigationBar = setting['common.hideNavigationBar'] === true
  let hideStatusBar = setting['common.hideStatusBar'] === true
  let immersiveFullscreen = setting['common.immersiveFullscreen'] !== false
  // MainActivity.onCreate 早于 JS，只能读 SharedPreferences；启动时把设置同步过去
  setImmersiveFullscreen(immersiveFullscreen)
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
    if (keys.includes('common.immersiveFullscreen')) {
      immersiveFullscreen = settings['common.immersiveFullscreen'] !== false
      setImmersiveFullscreen(immersiveFullscreen)
    }
    if (
      keys.includes('common.hideNavigationBar') ||
      keys.includes('common.hideStatusBar') ||
      keys.includes('common.immersiveFullscreen')
    )
      applySystemBars()
  }

  handlePicUpdate()
  global.state_event.on('playerMusicInfoChanged', handlePicUpdate)
  global.state_event.on('configUpdated', handleConfigUpdate)
  initPlatformUserData()
  global.state_event.on('configUpdated', handleSystemBarsUpdate)
  global.state_event.on(
    'configUpdated',
    (keys: Array<keyof LX.AppSetting>, settings: Partial<LX.AppSetting>) => {
      if (keys.includes('common.kg_cookie'))
        void musicRecognition
          .setRecognitionCookie('kg', settings['common.kg_cookie'] || '')
          .catch(() => {})
    }
  )

  const pendingLocalLists = new Map<string, Promise<void>>()
  const handlePlaylistUpdated = (changes: PlaylistTrackChanges) => {
    const { source, listId } = changes
    const account = capturePlaylistAccount(source)
    const delta = recordPlaylistTrackChanges(changes)
    if (!delta.size) return
    for (const target of listState.userList) {
      if (
        target.source !== source ||
        !isSameWrittenPlaylist(source, target.sourceListId || '', listId)
      )
        continue
      const task = (pendingLocalLists.get(target.id) ?? Promise.resolve())
        .then(async () => {
          if (!isCurrentPlaylistAccount(account)) return
          const current = await getListMusics(target.id)
          if (!isCurrentPlaylistAccount(account)) return
          const next = applyPlaylistTrackChanges<LX.Music.MusicInfo>(current, source, delta)
          if (next !== current) await overwriteListMusics(target.id, next)
        })
        .catch((error: unknown) => {
          if (isCurrentPlaylistAccount(account))
            log.error(
              `APP playlist_local_update_failed id=${target.id} source=${source} reason=${String(error)}`
            )
        })
        .finally(() => {
          if (pendingLocalLists.get(target.id) === task) pendingLocalLists.delete(target.id)
        })
      pendingLocalLists.set(target.id, task)
    }
  }
  global.app_event.on('playlist_updated', handlePlaylistUpdated)
}
