import type { AppEventTypes } from '@/event/appEvent'
import type { ListEventTypes } from '@/event/listEvent'
import type { DislikeEventTypes } from '@/event/dislikeEvent'
import type { StateEventTypes } from '@/event/stateEvent'
import type { I18n } from '@/lang/i18n'
import type { Buffer as _Buffer } from 'buffer'
import type { SettingScreenIds } from '@/screens/Home/Views/Setting'
import type { JumpIntent } from '@/core/jumpIntent'

// interface Process {
//   env: {
//     NODE_ENV: 'development' | 'production'
//   }
//   versions: {
//     app: string
//   }
// }
interface GlobalData {
  fontSize: number
  gettingUrlId: string
  isCarMode: boolean

  playerError: boolean
  // event_app: AppType
  // event_list: ListType

  playerStatus: {
    isInitialized: boolean
    isRegisteredService: boolean
    isIniting: boolean
  }
  restorePlayInfo: LX.Player.SavedPlayInfo | null
  isScreenKeepAwake: boolean
  isPlayedStop: boolean
  isEnableLog: boolean
  isEnableAccountLog: boolean
  isEnablePlayerLog: boolean
  isEnableSearchLog: boolean
  isEnableSyncLog: boolean
  isEnableXiaoaiLog: boolean
  playerTrackId: string

  /** 上一次成功提交给播放器的解析后轨道 musicId（可能来自切换后的平台） */
  playerResolvedMusicId: string

  qualityList: LX.QualityList
  apis: Partial<LX.UserApi.UserApiSources>
  apiInitPromise: [Promise<boolean>, boolean, (success: boolean) => void]

  jumpMyListPosition: boolean

  /**
   * 长按播放器定位当前歌曲所在列表的「跳转意图」。
   * 取代原先的 jumpTxPlaylistPosition / jumpKgPlaylistPosition 布尔位
   * （布尔位表达不了平台内的子列表）。详见 `@/core/jumpIntent`。
   */
  jumpIntent: JumpIntent | null

  settingActiveId: SettingScreenIds
  settingDetailTitle: string | null
  settingDetailBackHandler: (() => boolean) | null
  settingDetailActive: boolean

  /**
   * 首页是否正在滚动中，用于防止意外误触播放歌曲
   */
  homePagerIdle: boolean

  // windowInfo: {
  //   screenW: number
  //   screenH: number
  //   fontScale: number
  //   pixelRatio: number
  //   screenPxW: number
  //   screenPxH: number
  // }

  // syncKeyInfo: LX.Sync.KeyInfo
}
interface Artist {
  id: string | number
  name: string
}
declare global {
  var isDev: boolean
  var lx: GlobalData
  var i18n: I18n
  var app_event: AppEventTypes & {
    showArtistSelector: (artists: Artist[], onSelect: (artist: Artist) => void) => void
    triggerSearch: (text: string) => void
    'wy-cookie-set': (cookie: string) => void
    'tx-cookie-set': (cookie: string) => void
    'kg-cookie-set': (cookie: string) => void
    'xiaomi-cookie-set': (cookie: string) => void
    showWyLoginChoice: () => void
    showWebLogin: () => void
    showWyPhoneLogin: () => void
    showTxLoginChoice: () => void
    showTxWebLogin: () => void
    showKgWebLogin: () => void
    showXiaomiWebLogin: () => void
    showVideoPlayer: (url: string) => void
  }
  var list_event: ListEventTypes
  var dislike_event: DislikeEventTypes
  var state_event: StateEventTypes

  var Buffer: typeof _Buffer

  module NodeJS {
    interface ProcessVersions {
      app: string
    }
  }
  // var process: Process
}
