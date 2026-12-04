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
  isLandscapeEnvironment: false,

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

  playerResolvedMusicId: '',

  gettingUrlId: '',

  // qs 有内置取流，即使没装插件也应有音质表
  qualityList: { qs: ['320k', '128k'] },
  apis: {},
  apiInitPromise: [Promise.resolve(false), true, () => {}],

  jumpMyListPosition: false,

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
