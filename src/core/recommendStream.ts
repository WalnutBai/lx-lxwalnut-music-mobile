import { LIST_IDS, MUSIC_TOGGLE_MODE } from '@/config/constant'
import { addListMusics, playOnlineList } from '@/core/list'
import { getListMusicSync } from '@/utils/listManage'
import playerState from '@/store/player/state'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import { log } from '@/utils/log'

type RecommendStreamKind = 'guess' | 'radar'

const RECOMMEND_STREAM_BATCH = 5

const FETCH_SIZE = 30
const MAX_EMPTY_FETCH = 1
const MAX_SONG_IDS = 120
const PREFETCH_TARGET = 20

interface RecommendStream {
  kind: RecommendStreamKind
  label: string
  buffer: LX.Music.MusicInfoOnline[]
  seen: Set<string>
  songIds: Array<string | number>
  guessOffset: number
  radarPage: number
  radarDone: boolean
  emptyFetches: number
  exhausted: boolean
  loading: boolean
  pendingFill: Promise<void> | null
}

export const recommendStreamListId = (kind: RecommendStreamKind) => `rec_stream_tx_${kind}`

const listIdOf = (kind: RecommendStreamKind) => recommendStreamListId(kind)

const keyOf = (music: LX.Music.MusicInfoOnline): string => {
  const raw = music as any
  return `${music.source}__${raw?.meta?.songId ?? raw?.songmid ?? music.id}`
}

const idOf = (music: LX.Music.MusicInfoOnline): string | number | null => {
  const raw = music as any
  return raw?.meta?.id ?? raw?.songId ?? music.id ?? null
}

const countFresh = (stream: RecommendStream, list: LX.Music.MusicInfoOnline[]): number => {
  let fresh = 0
  for (const music of list) if (!stream.seen.has(keyOf(music))) fresh++
  return fresh
}

const tryGuess = async (
  stream: RecommendStream,
  from: number,
  songIds: Array<string | number>
): Promise<LX.Music.MusicInfoOnline[]> => {
  try {
    const res: any = await txDailyRec.getGuessRecommend(
      FETCH_SIZE,
      from,
      songIds.slice(-MAX_SONG_IDS)
    )
    return (res?.list ?? []) as LX.Music.MusicInfoOnline[]
  } catch (error: any) {
    log.warn(
      `REC_STREAM event=guess_fetch_failed from=${from} songIds=${songIds.length} reason=${error?.message ?? error}`
    )
    return []
  }
}

const tryRadar = async (stream: RecommendStream): Promise<LX.Music.MusicInfoOnline[]> => {
  if (stream.radarDone) return []
  const page = stream.radarPage
  try {
    const res: any = await txDailyRec.getRadarRecommend(page)
    stream.radarPage = page + 1
    if (res?.hasMore === false) stream.radarDone = true
    return (res?.list ?? []) as LX.Music.MusicInfoOnline[]
  } catch (error: any) {
    log.warn(`REC_STREAM event=radar_fetch_failed page=${page} reason=${error?.message ?? error}`)
    return []
  }
}

const fetchBatch = async (stream: RecommendStream): Promise<LX.Music.MusicInfoOnline[]> => {
  if (stream.kind === 'radar') return await tryRadar(stream)

  const from = stream.guessOffset
  const byOffset = await tryGuess(stream, from, [])
  if (countFresh(stream, byOffset) > 0) {
    stream.guessOffset = from + byOffset.length
    return byOffset
  }

  const withSeen = await tryGuess(stream, from, stream.songIds)
  if (countFresh(stream, withSeen) > 0) {
    log.info(`REC_STREAM event=guess_page_used source=songIds from=${from}`)
    stream.guessOffset = from + withSeen.length
    return withSeen
  }

  const fromZero = await tryGuess(stream, 0, stream.songIds)
  if (countFresh(stream, fromZero) > 0) {
    log.info('REC_STREAM event=guess_page_used source=songIds from=0')
    return fromZero
  }

  const radar = await tryRadar(stream)
  if (countFresh(stream, radar) > 0) {
    log.info(`REC_STREAM event=guess_fallback_radar page=${stream.radarPage - 1}`)
    return radar
  }

  return []
}

const fillOnly = (stream: RecommendStream, target: number): Promise<void> => {
  if (stream.pendingFill) return stream.pendingFill

  const run = (async () => {
    while (stream.buffer.length < target && !stream.exhausted && stream.emptyFetches < MAX_EMPTY_FETCH) {
      const batch = await fetchBatch(stream)
      let fresh = 0
      for (const music of batch) {
        const key = keyOf(music)
        if (stream.seen.has(key)) continue
        stream.seen.add(key)
        const songId = idOf(music)
        if (songId) stream.songIds.push(songId)
        stream.buffer.push(music)
        fresh++
      }
      if (stream.songIds.length > MAX_SONG_IDS) {
        stream.songIds.splice(0, stream.songIds.length - MAX_SONG_IDS)
      }
      if (fresh) {
        stream.emptyFetches = 0
      } else if (++stream.emptyFetches >= MAX_EMPTY_FETCH) {
        stream.exhausted = true
        log.warn(`REC_STREAM event=exhausted kind=${stream.kind} from=${stream.guessOffset}`)
      }
    }
  })()

  stream.pendingFill = run
  run.then(
    () => {
      if (stream.pendingFill === run) stream.pendingFill = null
    },
    () => {
      if (stream.pendingFill === run) stream.pendingFill = null
    }
  )
  return run
}

const loadMore = async (stream: RecommendStream): Promise<number> => {
  if (stream.loading) return 0
  stream.loading = true
  try {
    await fillOnly(stream, RECOMMEND_STREAM_BATCH)
    const taken = stream.buffer.splice(0, RECOMMEND_STREAM_BATCH)
    if (!taken.length) return 0
    await addListMusics(LIST_IDS.TEMP, taken, 'bottom')
    void fillOnly(stream, PREFETCH_TARGET).catch(() => {})
    return taken.length
  } finally {
    stream.loading = false
  }
}

let activeStream: RecommendStream | null = null

const currentStream = (): RecommendStream | null => {
  if (!activeStream) return null
  if (playerState.playInfo.playerListId !== LIST_IDS.TEMP) return null
  if (String(listState.tempListMeta.id ?? '') !== listIdOf(activeStream.kind)) return null
  return activeStream
}

export const startRecommendStream = async (
  kind: RecommendStreamKind,
  label: string,
  songs: LX.Music.MusicInfoOnline[]
): Promise<void> => {
  const initial = songs.slice(0, RECOMMEND_STREAM_BATCH)
  if (!initial.length) return

  const stream: RecommendStream = {
    kind,
    label,
    buffer: [],
    seen: new Set(),
    songIds: [],
    guessOffset: 0,
    radarPage: 1,
    radarDone: false,
    emptyFetches: 0,
    exhausted: false,
    loading: false,
    pendingFill: null,
  }
  for (const music of songs) {
    stream.seen.add(keyOf(music))
    const songId = idOf(music)
    if (songId) stream.songIds.push(songId)
  }
  if (kind === 'guess') stream.guessOffset = songs.length
  else stream.radarPage = 2
  stream.buffer.push(...songs.slice(RECOMMEND_STREAM_BATCH))

  activeStream = stream
  log.info(
    `REC_STREAM event=start kind=${kind} offer=${songs.length} queue=${initial.length} buffer=${stream.buffer.length}`
  )
  await playOnlineList(listIdOf(kind), initial, 0)
  void fillOnly(stream, PREFETCH_TARGET).catch(() => {})
}

export const extendRecommendStreamIfNeeded = async (): Promise<boolean> => {
  const stream = currentStream()
  if (!stream) return false
  const playMethod = settingState.setting['player.togglePlayMethod']
  if (playMethod === MUSIC_TOGGLE_MODE.singleLoop || playMethod === MUSIC_TOGGLE_MODE.none)
    return false
  const list = getListMusicSync(LIST_IDS.TEMP)
  if (!list.length) return false
  const currentId = playerState.playMusicInfo.musicInfo?.id
  const index = list.findIndex((music) => music.id === currentId)
  const playIndex = playerState.playInfo.playerPlayIndex
  const atLast = index === list.length - 1 || (index < 0 && playIndex >= list.length - 1)
  if (!atLast) return false
  const added = await loadMore(stream)
  log.info(
    `REC_STREAM event=extend kind=${stream.kind} index=${index} playIndex=${playIndex} total=${list.length} added=${added} buffer=${stream.buffer.length}`
  )
  return added > 0
}

export const loadMoreRecommendStream = async (): Promise<number> => {
  const stream = currentStream()
  if (!stream) return 0
  if (stream.exhausted && !stream.buffer.length) {
    stream.exhausted = false
    stream.emptyFetches = 0
    stream.radarDone = false
  }
  return await loadMore(stream)
}

export const hasRecommendStream = (): boolean => currentStream() != null

export const currentRecommendStreamLabel = (): string => currentStream()?.label ?? ''

export const isRecommendStreamExhausted = (): boolean => {
  const stream = currentStream()
  return !stream || (stream.exhausted && !stream.buffer.length)
}
