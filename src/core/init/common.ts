import playerState from '@/store/player/state'
import { prefetch } from '@/components/common/ImageBackground'
import { setBgPic } from '@/core/common'
import { setSystemBarsVisibility } from '@/utils/nativeModules/utils'
import { initPlatformUserData } from '@/core/platformPlaylists'
import listState from '@/store/list/state'
import syncSourceList, { getSourceListIdentity } from '@/core/syncSourceList'
import { isSamePlaylistDetail } from '@/core/songlist'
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

  const refreshingPlaylists = new Map<string, { next?: () => Promise<void> }>()
  const handlePlaylistUpdated = ({ source, listId }: { source: string; listId: string }) => {
    if (source !== 'wy' && source !== 'tx' && source !== 'kg') return
    const target = listState.userList.find(
      (list) =>
        list.source === source &&
        getSourceListIdentity(source, list.sourceListId || '') ===
          getSourceListIdentity(source, listId)
    )
    if (!target) return
    const account = capturePlaylistAccount(source)
    const current = refreshingPlaylists.get(target.id)
    const state: { next?: () => Promise<void> } = current ?? {}
    state.next = async () => {
      const canApply = () => !state.next && isCurrentPlaylistAccount(account)
      if (!canApply()) return
      try {
        const reuseDetail = isSamePlaylistDetail(source, target.sourceListId || '', listId)
        await syncSourceList(target, reuseDetail, canApply)
      } catch (error: unknown) {
        if (canApply())
          log.error(
            `APP playlist_sync_failed stage=sync id=${target.id} source=${source} reason=${error instanceof Error ? error.message : String(error)}`
          )
      }
    }
    if (current) return
    refreshingPlaylists.set(target.id, state)
    void (async () => {
      try {
        while (state.next) {
          const run = state.next
          state.next = undefined
          await run()
        }
      } finally {
        refreshingPlaylists.delete(target.id)
      }
    })()
  }
  global.app_event.on('playlist_updated', handlePlaylistUpdated)
}
