import { version } from '../../package.json'
import { createAppEventHub } from '@/event/appEvent'
import { createListEventHub } from '@/event/listEvent'
import { createDislikeEventHub } from '@/event/dislikeEvent'
import { createStateEventHub } from '@/event/stateEvent'
if (process.versions == null) {
  // @ts-expect-error
  process.versions = {
    app: version,
  }
} else process.versions.app = version

global.lx = {
  fontSize: 0.9,
  playerStatus: {
    isInitialized: false,
    isRegisteredService: false,
    isIniting: false,
  },
  isCarMode: false,

  playerError: false,
  restorePlayInfo: null,

  isScreenKeepAwake: false,

  isPlayedStop: false,

  isEnableLog: false,
  isEnableAccountLog: false,
  isEnablePlayerLog: false,
  isEnableSearchLog: false,
  isEnableSyncLog: false,
  isEnableXiaoaiLog: false,

  playerTrackId: '',

  // 上一次成功提交给播放器的「解析后轨道 musicId」（可能来自切换后的平台，如 tx_xxx）。
  // 续播判定用它与 playerTrackId 精确比对，避免平台切换后与原始歌曲裸 id 前缀不一致被误判为 mismatch。
  playerResolvedMusicId: '',

  gettingUrlId: '',

  qualityList: {},
  apis: {},
  apiInitPromise: [Promise.resolve(false), true, () => { }],

  jumpMyListPosition: false,
  jumpIntent: null,

  settingActiveId: 'basic',
  settingDetailTitle: null,
  settingDetailBackHandler: null,
  settingDetailActive: false,

  homePagerIdle: true,
}

global.app_event = createAppEventHub()
global.list_event = createListEventHub()
global.dislike_event = createDislikeEventHub()
global.state_event = createStateEventHub()
