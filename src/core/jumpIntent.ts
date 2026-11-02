import playerState from '@/store/player/state'

export type JumpIntentKind =
  | 'userList'
  | 'songlist'
  | 'dailyRec'
  | 'topCard'
  | 'personalFm'
  | 'cloud'
  | 'search'
  | 'playHistory'

export interface JumpIntent {
  source: '' | 'wy' | 'tx' | 'kg'
  kind: JumpIntentKind
  id?: string
  section?: string
}

export const setJumpIntent = (intent: JumpIntent | null) => {
  global.lx.jumpIntent = intent
}

export const peekJumpIntent = (): JumpIntent | null => global.lx.jumpIntent

export const takeJumpIntent = (): JumpIntent | null => {
  const intent = global.lx.jumpIntent
  global.lx.jumpIntent = null
  return intent
}

export const clearJumpIntent = () => {
  global.lx.jumpIntent = null
}

export const getPlayingMusicInfo = (): LX.Music.MusicInfo | null => {
  const raw = playerState.playMusicInfo.musicInfo
  if (!raw) return null
  return 'progress' in raw ? raw.metadata.musicInfo : raw
}

export const scrollToPlayingWhenReady = (
  getList: () => LX.Music.MusicInfoOnline[] | undefined,
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void,
  info: LX.Music.MusicInfoOnline,
  options?: { maxTries?: number; interval?: number }
): (() => void) => {
  const maxTries = options?.maxTries ?? 20
  const interval = options?.interval ?? 300
  let tries = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let cancelled = false

  const tick = () => {
    if (cancelled) return
    tries++
    const list = getList()
    if (list?.some((item) => item.id === info.id)) {
      scrollToInfo(info)
      return
    }
    if (tries < maxTries) timer = setTimeout(tick, interval)
  }

  timer = setTimeout(tick, interval)
  return () => {
    cancelled = true
    if (timer) clearTimeout(timer)
  }
}
