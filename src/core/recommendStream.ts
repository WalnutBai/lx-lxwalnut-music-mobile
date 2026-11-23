import { LIST_IDS, MUSIC_TOGGLE_MODE } from '@/config/constant'
import { addListMusics, playOnlineList } from '@/core/list'
import { getListMusicSync } from '@/utils/listManage'
import playerState from '@/store/player/state'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import wyDailyRec from '@/utils/musicSdk/wy/dailyRec'
import wyHomeFeed from '@/utils/musicSdk/wy/homeFeed'
import wyExtended from '@/utils/musicSdk/wy/extended'
import wyArtist from '@/utils/musicSdk/wy/artist'
import kgHomeFeed from '@/utils/musicSdk/kg/homeFeed'
import { log } from '@/utils/log'

/**
 * Sources of a recommendation stream.
 * 2026-11-05 the user asked that "tap the card, the songs already fetched go
 * into the play queue, and load-more keeps working" also cover:
 * - QQ: guess / radar (existing) + **recommend new songs** (new)
 * - Netease: **new songs / similar songs / personal FM / similar artist** (all new)
 */
type RecommendStreamKind =
  | 'guess'
  | 'radar'
  | 'txNew'
  | 'wyNew'
  | 'wySimilar'
  | 'wyFm'
  | 'wyRoam'
  | 'wySimilarArtist'
  | 'kgGuess'

const RECOMMEND_STREAM_BATCH = 5

const FETCH_SIZE = 30
const MAX_EMPTY_FETCH = 1
const MAX_SONG_IDS = 120
const PREFETCH_TARGET = 20

const batchSizeOf = (kind: RecommendStreamKind): number =>
  kind === 'kgGuess' ? 1 : RECOMMEND_STREAM_BATCH
const prefetchTargetOf = (kind: RecommendStreamKind): number =>
  kind === 'kgGuess' ? 1 : PREFETCH_TARGET
const maxEmptyOf = (kind: RecommendStreamKind): number => (kind === 'kgGuess' ? 3 : MAX_EMPTY_FETCH)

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
  /** Load-more context per stream kind (seed song / artist) and the fetched offset */
  context: {
    songId?: string
    artistId?: string
    mode?: string
    scene?: string
    seedIds?: string[]
    seedPicked?: boolean
    offset: number
  }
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

const fetchGuessBatch = async (stream: RecommendStream): Promise<LX.Music.MusicInfoOnline[]> => {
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

/**
 * Fetch one more batch for each stream kind.
 * True pagination exists only for: Netease similar songs (offset), Netease
 * top songs of a similar artist (offset), personal FM (random each call).
 * QQ / Netease "new songs" APIs have no page parameter, so repeated calls are
 * deduped by `seen`; when nothing new comes back the stream is marked
 * exhausted and the UI shows "no more".
 */
const fetchBatch = async (stream: RecommendStream): Promise<LX.Music.MusicInfoOnline[]> => {
  try {
    switch (stream.kind) {
      case 'txNew': {
        const res: any = await txDailyRec.getHomeRecommendSongs()
        return (res?.list ?? res ?? []) as LX.Music.MusicInfoOnline[]
      }
      case 'wyNew': {
        const res: any = await wyHomeFeed.getNewSongs(30)
        return (res?.list ?? res ?? []) as LX.Music.MusicInfoOnline[]
      }
      case 'wyFm': {
        const res: any = await wyExtended.getPersonalFm()
        return (res?.list ?? res ?? []) as LX.Music.MusicInfoOnline[]
      }
      case 'wyRoam': {
        const { scene, mode } = stream.context
        const res: any = await wyExtended.getRoamSongs({
          mode: scene ? 'SCENE_RCMD' : (mode ?? 'DEFAULT'),
          submode: scene ?? '',
          limit: FETCH_SIZE,
        })
        return (res?.list ?? res ?? []) as LX.Music.MusicInfoOnline[]
      }
      case 'wySimilar': {
        /*
          The similar-songs API returns a fixed small batch per seed song
          (about 5 in practice), and offset paging returns that same batch, so
          dedup yields no new songs and the stream goes exhausted at once.
          Rotating the seed song is more productive: the seed pool is the
          current queue / card songs, which keeps load-more useful.
        */
        const pool = (
          stream.context.seedIds?.length
            ? stream.context.seedIds
            : stream.context.songId
              ? [stream.context.songId]
              : []
        ).filter(Boolean)
        if (!pool.length) return []

        const pickSeed = (exclude?: string): string => {
          const rest = exclude ? pool.filter((id) => id !== exclude) : pool
          const candidates = rest.length ? rest : pool
          return String(candidates[Math.floor(Math.random() * candidates.length)])
        }

        if (!stream.context.seedPicked) {
          stream.context.seedPicked = true
          if (pool.length > 1) stream.context.songId = pickSeed(stream.context.songId)
        }
        if (!stream.context.songId) stream.context.songId = pickSeed()

        const fetchBySeed = async (seed: string, offset: number) => {
          const res: any = await wyDailyRec.getSimilarSongs(seed, 30, offset)
          const list = (res?.list ?? res ?? []) as LX.Music.MusicInfoOnline[]
          log.info(
            `REC_STREAM event=wy_similar_fetch seed=${seed} offset=${offset} count=${list.length} fresh=${countFresh(stream, list)}`
          )
          return list
        }

        const seed = stream.context.songId
        let list = await fetchBySeed(seed, stream.context.offset)
        stream.context.offset += list.length
        if (countFresh(stream, list) > 0) return list

        const nextSeed = pickSeed(seed)
        if (nextSeed === seed) return list
        log.info(`REC_STREAM event=wy_similar_rotate from=${seed} to=${nextSeed}`)
        stream.context.songId = nextSeed
        stream.context.offset = 0
        list = await fetchBySeed(nextSeed, 0)
        stream.context.offset = list.length
        return list
      }
      case 'wySimilarArtist': {
        if (!stream.context.artistId) return []
        const res: any = await wyArtist.getSongs(
          stream.context.artistId,
          'hot',
          100,
          stream.context.offset
        )
        const list = (res?.list ?? res ?? []) as LX.Music.MusicInfoOnline[]
        stream.context.offset += list.length
        return list
      }
      case 'kgGuess': {
        const res: any = await kgHomeFeed.getGuessSongs(1)
        return (Array.isArray(res) ? res : (res?.list ?? [])) as LX.Music.MusicInfoOnline[]
      }
      case 'radar':
        return await tryRadar(stream)
      case 'guess':
      default:
        return await fetchGuessBatch(stream)
    }
  } catch (error: any) {
    log.warn(
      `REC_STREAM event=fetch_failed kind=${stream.kind} offset=${stream.context.offset} reason=${
        error?.message ?? error
      }`
    )
    return []
  }
}

const fillOnly = (stream: RecommendStream, target: number): Promise<void> => {
  if (stream.pendingFill) return stream.pendingFill

  const run = (async () => {
    const maxEmpty = maxEmptyOf(stream.kind)
    while (stream.buffer.length < target && !stream.exhausted && stream.emptyFetches < maxEmpty) {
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
      } else if (++stream.emptyFetches >= maxEmpty) {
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
    const batchSize = batchSizeOf(stream.kind)
    await fillOnly(stream, batchSize)
    const taken = stream.buffer.splice(0, batchSize)
    if (!taken.length) return 0
    const before = getListMusicSync(LIST_IDS.TEMP).length
    await addListMusics(LIST_IDS.TEMP, taken, 'bottom')
    const after = getListMusicSync(LIST_IDS.TEMP).length
    log.info(
      `REC_STREAM event=load_more kind=${stream.kind} taken=${taken.length} temp_before=${before} temp_after=${after}`
    )
    void fillOnly(stream, prefetchTargetOf(stream.kind)).catch(() => {})
    return taken.length
  } finally {
    stream.loading = false
  }
}

let activeStream: RecommendStream | null = null

const currentStream = (): RecommendStream | null => {
  if (!activeStream) return null
  const expected = listIdOf(activeStream.kind)
  const playing = String(playerState.playInfo.playerListId ?? '')
  const tempMeta = String(listState.tempListMeta.id ?? '')
  /*
    2026-11-05 fix "similar songs stuck at 5": this used to require both
    `playerListId === TEMP` AND `tempListMeta.id === the stream virtual id`.
    Those two values live in different stores (player / list); whenever either
    is out of sync (switching manually inside the queue, restoring a position,
    opening another list first) the stream is not recognised, loadMore returns
    0 and the list never grows past 5. Either match is enough now, and a
    mismatch logs its reason.
  */
  const listMatches = tempMeta === expected
  const playerMatches = playing === LIST_IDS.TEMP || playing === expected
  if (!listMatches && !playerMatches) {
    log.info(
      `REC_STREAM event=stream_mismatch kind=${activeStream.kind} expected=${expected} playerListId=${playing} tempMeta=${tempMeta}`
    )
    return null
  }
  return activeStream
}

interface TempListPosition {
  total: number
  index: number
  playIndex: number
}

const tempListPosition = (): TempListPosition | null => {
  const list = getListMusicSync(LIST_IDS.TEMP)
  if (!list.length) return null
  const currentId = playerState.playMusicInfo.musicInfo?.id
  const index = currentId ? list.findIndex((music) => music.id === currentId) : -1
  return { total: list.length, index, playIndex: playerState.playInfo.playerPlayIndex }
}

const isNearLastOf = (pos: TempListPosition): boolean =>
  pos.index >= 0 ? pos.index >= pos.total - 2 : pos.playIndex >= pos.total - 2

export const startRecommendStream = async (
  kind: RecommendStreamKind,
  label: string,
  songs: LX.Music.MusicInfoOnline[],
  context?: { songId?: string; artistId?: string; mode?: string; scene?: string }
): Promise<void> => {
  const seedIds = (() => {
    const out = new Set<string>()
    if (context?.songId) out.add(String(context.songId))
    for (const music of songs) {
      const id = (music as any)?.meta?.songId
      if (id) out.add(String(id))
    }
    return [...out]
  })()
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
    context: {
      songId: context?.songId,
      artistId: context?.artistId,
      mode: context?.mode,
      scene: context?.scene,
      seedIds,
      offset: 0,
    },
  }
  if (kind === 'guess') stream.guessOffset = songs.length
  else if (kind === 'radar') stream.radarPage = 2
  else stream.context.offset = songs.length

  /*
    The first song played must be the one shown on the card cover.
    Earlier the live sources fetched a fresh batch and played that instead,
    so the card cover and the actual playback disagreed. Queue the card songs
    as-is; extra songs are fetched afterwards by `fillOnly` / load-more.
    `kgGuess` used to queue only the visible song, which made its queue hold two
    tracks while the card detail showed fifteen; it now queues the whole card and
    keeps requesting later tracks one by one when load-more runs.
  */
  for (const music of songs) {
    stream.seen.add(keyOf(music))
    const songId = idOf(music)
    if (songId) stream.songIds.push(songId)
  }
  stream.buffer.push(...songs)

  const initial = stream.buffer.splice(
    0,
    kind === 'kgGuess' ? stream.buffer.length : batchSizeOf(kind)
  )
  if (!initial.length) {
    log.warn(`REC_STREAM event=start_empty kind=${kind}`)
    return
  }

  activeStream = stream
  log.info(
    `REC_STREAM event=start kind=${kind} offer=${songs.length} queue=${initial.length} buffer=${stream.buffer.length}`
  )
  await playOnlineList(listIdOf(kind), initial, 0)
  void fillOnly(stream, prefetchTargetOf(kind)).catch(() => {})
}

export const extendRecommendStreamIfNeeded = async (): Promise<boolean> => {
  const stream = currentStream()
  if (!stream) return false
  const playMethod = settingState.setting['player.togglePlayMethod']
  if (playMethod === MUSIC_TOGGLE_MODE.singleLoop || playMethod === MUSIC_TOGGLE_MODE.none)
    return false
  const pos = tempListPosition()
  if (!pos) return false
  /*
    2026-11-05 fix "playback stops after the last song": this used to extend
    only when really sitting on the last track (`index === list.length - 1`).
    But `index` relies on song-id matching, and once a source switch or an id
    mismatch makes it -1 the code keeps believing it is not at the end, so
    nothing is fetched and playback just stops. Now prefetch starts one song
    earlier (second to last), and `index < 0` falls back to `playIndex`.
  */
  const nearLast = isNearLastOf(pos)
  log.info(
    `REC_STREAM event=extend_check kind=${stream.kind} index=${pos.index} playIndex=${pos.playIndex} total=${pos.total} nearLast=${nearLast} buffer=${stream.buffer.length}`
  )
  if (!nearLast) return false
  const added = await loadMore(stream)
  log.info(
    `REC_STREAM event=extend kind=${stream.kind} index=${pos.index} playIndex=${pos.playIndex} total=${pos.total} added=${added} buffer=${stream.buffer.length}`
  )
  return added > 0
}

/**
 * 2026-11-05 the way the user wanted it: **remember the last song the API
 * returned**; as soon as the user starts playing that song (it is the last
 * item of the queue) fire one request for the next batch. No longer depends on
 * a "playback ended" event, which the native layer can swallow.
 * Returns whether any song was actually added.
 */
export const extendStreamOnPlayingLastSong = async (): Promise<boolean> => {
  const stream = currentStream()
  if (!stream) return false
  // Single loop / no-repeat needs no extension (the extra songs would never play)
  const playMethod = settingState.setting['player.togglePlayMethod']
  if (playMethod === MUSIC_TOGGLE_MODE.singleLoop || playMethod === MUSIC_TOGGLE_MODE.none)
    return false

  const list = getListMusicSync(LIST_IDS.TEMP)
  const currentId = playerState.playMusicInfo.musicInfo?.id
  if (!list.length || !currentId) return false
  const index = list.findIndex((music) => music.id === currentId)
  log.info(
    `REC_STREAM event=play_check kind=${stream.kind} index=${index} total=${list.length} buffer=${stream.buffer.length}`
  )
  /*
    2026-11-05 second fix: waiting until the last song is already playing is
    too late. On auto-advance `playerLoadstart` fires before the state update,
    so the last-song check often misses, playback falls back to song 1 and only
    reaches song 6 on the next round. Extending one song earlier (second to
    last) keeps the next batch queued by the time the last song ends.
  */
  if (index < 0 || index < list.length - 2) return false

  const added = await loadMore(stream)
  log.info(`REC_STREAM event=play_extend kind=${stream.kind} added=${added}`)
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

/**
 * Whether the recommend stream's queue is down to its last two tracks, i.e. the point
 * where an extension is legitimate. `playerEnded` uses this to tell apart "the early
 * extension was skipped because the queue is still long" (plain next song) from "the
 * queue really is at the end" (top up, then continue).
 */
export const isRecommendStreamNearEnd = (): boolean => {
  if (!currentStream()) return false
  const pos = tempListPosition()
  return pos != null && isNearLastOf(pos)
}

export const hasRecommendStream = (): boolean => currentStream() != null

export const currentRecommendStreamLabel = (): string => currentStream()?.label ?? ''

export const isRecommendStreamExhausted = (): boolean => {
  const stream = currentStream()
  return !stream || (stream.exhausted && !stream.buffer.length)
}
