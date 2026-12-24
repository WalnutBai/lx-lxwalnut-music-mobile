import zh_cn from './zh-cn.json'
import zh_tw from './zh-tw.json'

type Message = Record<keyof typeof zh_cn, string> | Record<keyof typeof zh_tw, string>

const langs = [
  {
    name: '简体中文',
    locale: 'zh_cn',
    // alternate: 'zh-hans',
    country: 'cn',
    fallback: true,
    message: zh_cn,
  },
  {
    name: '繁體中文',
    locale: 'zh_tw',
    // alternate: 'zh-hant',
    country: 'cn',
    message: zh_tw,
  },
] as const

const langList: Array<{
  name: string
  locale: (typeof langs)[number]['locale']
  // alternate?: string
}> = []
type Messages = Record<(typeof langs)[number]['locale'], Message>

// @ts-expect-error
const messages: Messages = {}

langs.forEach((item) => {
  langList.push({
    name: item.name,
    locale: item.locale,
    // alternate: item.alternate,
  })
  messages[item.locale] = item.message
})

// Display names shared by playback settings and the WebDAV conflict UI.
const PLAYBACK_QUALITY_LABELS: Record<string, string> = {
  master: 'Master',
  atmos_plus: 'Atmos2.0',
  atmos: 'Atmos',
  hires: 'Hi-Res',
  flac: 'FLAC',
  '320k': '320K',
  '192k': '192K',
  '128k': '128K',
}
export const getPlaybackQualityLabel = (value: string) =>
  Object.prototype.hasOwnProperty.call(PLAYBACK_QUALITY_LABELS, value) ? PLAYBACK_QUALITY_LABELS[value] : value.toUpperCase()

export const PLAY_MODE_LABELS: Readonly<Record<string, keyof Message>> = {
  listLoop: 'play_list_loop', random: 'play_list_random', list: 'play_list_order',
  singleLoop: 'play_single_loop', heartbeat: 'play_heartbeat', none: 'play_single',
}
export const FAILURE_STRATEGY_LABELS: Readonly<Record<string, keyof Message>> = {
  togglePlatform: 'setting_play_failure_toggle_platform',
  lowerQuality: 'setting_play_failure_lower_quality',
  toggleSource: 'setting_play_failure_toggle_source',
  playNext: 'setting_play_failure_play_next',
}

export { langList, messages }

export type { Messages, Message }

export * from './i18n'
