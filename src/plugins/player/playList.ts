import TrackPlayer, { State } from 'react-native-track-player'
import { updateWidget } from '@/utils/nativeModules/musicWidget'
import BackgroundTimer from 'react-native-background-timer'
import { defaultUrl } from '@/config'
import { btoa } from 'react-native-quick-base64'
// import { action as playerAction } from '@/store/modules/player'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { webDAVLog } from '@/core/webdavMusic/logger'
import { getPosition, getDuration } from './utils'

const list: LX.Player.Track[] = []

const defaultUserAgent =
  'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'
const wyStreamHeaders = {
  Referer: 'https://music.163.com/',
  Origin: 'https://music.163.com',
}
const httpRxp = /^(https?:\/\/.+|\/.+)/
const wyMediaUrlRxp = /^https?:\/\/(?:[^/]+\.)?music\.126\.net\//

// content:// and other provider URIs must reach ExoPlayer untouched: percent-encoding them
// into file:// turns them into unreadable paths, which silently kills "open with" playback.
const nonFileSchemeRxp = /^[a-z][a-z0-9+.-]*:\/\//i

const toLocalFileUri = (path: string): string => {
  if (nonFileSchemeRxp.test(path) && !/^file:\/\//i.test(path)) return path
  const raw = path.startsWith('file://') ? path.slice('file://'.length) : path
  const encoded = raw
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `file://${encoded}`
}

export const state = {
  isPlaying: false,
  prevDuration: -1,
}

const widgetSyncInfo: {
  title: string
  artist: string
  album: string
  artwork: string | undefined
  isPlaying: boolean
  trackId: string
  musicId: LX.Player.MusicInfo['id']
} = {
  title: 'LX-X Music',
  artist: '未在播放',
  album: '',
  artwork: undefined,
  isPlaying: false,
  trackId: '',
  musicId: null,
}
let widgetSyncTimer: ReturnType<typeof BackgroundTimer.setInterval> | null = null

const syncWidgetNow = async () => {
  const { trackId, musicId } = widgetSyncInfo
  const [position, duration] = await Promise.all([
    getPosition().catch(() => 0),
    getDuration().catch(() => 0),
  ])
  if (trackId !== widgetSyncInfo.trackId || trackId !== global.lx.playerTrackId) return
  if (widgetSyncInfo.isPlaying && Number.isFinite(duration) && duration > 0 &&
      duration !== state.prevDuration && playerState.musicInfo.id === musicId) {
    // Streaming duration may become available after the first Playing event.
    state.prevDuration = duration
    delayUpdateMusicInfo(playerState.musicInfo, playerState.lastLyric)
  }
  void updateWidget(
    widgetSyncInfo.title,
    widgetSyncInfo.artist,
    widgetSyncInfo.album,
    widgetSyncInfo.isPlaying,
    widgetSyncInfo.artwork,
    position,
    duration
  ).catch(() => {})
}

const formatMusicInfo = (musicInfo: LX.Player.PlayMusic) => {
  return 'progress' in musicInfo
    ? {
        id: musicInfo.id,
        pic: musicInfo.metadata.musicInfo.meta.picUrl,
        name: musicInfo.metadata.musicInfo.name,
        singer: musicInfo.metadata.musicInfo.singer,
        album: musicInfo.metadata.musicInfo.meta.albumName,
      }
    : {
        id: musicInfo.id,
        pic: musicInfo.meta.picUrl,
        name: musicInfo.name,
        singer: musicInfo.singer,
        album: musicInfo.meta.albumName,
      }
}

const getTrackSource = (musicInfo: LX.Player.PlayMusic) => {
  return 'progress' in musicInfo ? musicInfo.metadata.musicInfo.source : musicInfo.source
}

const biliMediaUrlRxp = /^https?:\/\/(?:[^/]+\.)?bilivideo\.com\//

const getTrackHeaders = (musicInfo: LX.Player.PlayMusic, url?: string) => {
  if (!url || !/^https?:\/\//.test(url)) return undefined

  const rawMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  const isWebDAV = 'webdav' in rawMusicInfo.meta && rawMusicInfo.meta.webdav === true
  if (isWebDAV) {
    const username = settingState.setting['sync.webdav.username']
    const password = settingState.setting['sync.webdav.password']
    webDAVLog?.info('getTrackHeaders: WebDAV auth', {
      hasUsername: !!username,
      hasPassword: !!password,
    })
    if (username && password) {
      return {
        Authorization: 'Basic ' + btoa(`${username}:${password}`),
      }
    }
  }

  if (wyMediaUrlRxp.test(url)) return undefined
  const source = getTrackSource(musicInfo)
  if (source === 'wy') return wyStreamHeaders
  if (source === 'bilibili') {
    const id = 'progress' in musicInfo ? musicInfo.metadata.musicInfo.id : musicInfo.id
    const bvidMatch = id?.match(/BV[a-zA-Z0-9]+/)
    const bvid = bvidMatch ? bvidMatch[0] : ''
    const headers = {
      Referer: `https://www.bilibili.com/video/${bvid}`,
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36 Edg/89.0.774.63',
    }
    return headers
  }
  return undefined
}

const getTrackUserAgent = (musicInfo: LX.Player.PlayMusic, url?: string) => {
  if (!url || !/^https?:\/\//.test(url)) return undefined
  if (getTrackSource(musicInfo) === 'wy' && wyMediaUrlRxp.test(url)) return ''
  return defaultUserAgent
}

const buildTrackExtra = (musicInfo: LX.Player.PlayMusic, url?: string) => {
  const headers = getTrackHeaders(musicInfo, url)
  const source = getTrackSource(musicInfo)
  const result: any = {}

  if (source === 'bilibili') {
    if (headers) {
      result.headers = headers
    }
    result.userAgent =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36 Edg/89.0.774.63'
  } else {
    if (headers) {
      result.headers = headers
    } else {
      const userAgent = getTrackUserAgent(musicInfo, url)
      if (userAgent != null) {
        result.userAgent = userAgent
      }
    }
  }

  webDAVLog?.info('buildTrackExtra', {
    source,
    urlPrefix: url?.substring(0, 80),
    hasHeaders: !!result.headers,
    hasUserAgent: !!result.userAgent,
  })

  return result
}

const buildTracks = (
  musicInfo: LX.Player.PlayMusic,
  url?: LX.Player.Track['url'],
  duration?: LX.Player.Track['duration']
): LX.Player.Track[] => {
  const mInfo = formatMusicInfo(musicInfo)
  const track = [] as LX.Player.Track[]
  const album = mInfo.album || undefined
  const artwork = mInfo.pic && httpRxp.test(mInfo.pic) ? mInfo.pic : undefined
  const extra = typeof url === 'string' ? buildTrackExtra(musicInfo, url) : {}
  if (url) {
    const trackUrl = toLocalFileUri(url)
    console.log(
      `[PLAYER][track] build id=${mInfo.id} source=${getTrackSource(musicInfo)} raw=${url} final=${trackUrl}`
    )
    const trackItem = {
      id: `${mInfo.id}__//${Math.random()}__//${trackUrl}`,
      url: trackUrl,
      title: mInfo.name || 'Unknow',
      artist: mInfo.singer || 'Unknow',
      album,
      artwork,
      ...extra,
      musicId: mInfo.id,
      // original: { ...musicInfo },
      duration,
    }
    track.push(trackItem)
  }
  track.push({
    id: `${mInfo.id}__//${Math.random()}__//default`,
    url: defaultUrl,
    title: mInfo.name || 'Unknow',
    artist: mInfo.singer || 'Unknow',
    album,
    artwork,
    musicId: mInfo.id,
    // original: { ...musicInfo },
    duration: 0,
  })
  return track
}

const isTempTrack = (trackId: string) => /\/\/default$/.test(trackId)

export const getCurrentTrackId = async () => {
  const currentTrackIndex = await TrackPlayer.getCurrentTrack()
  return list[currentTrackIndex]?.id
}
export const getCurrentTrack = async () => {
  const currentTrackIndex = await TrackPlayer.getCurrentTrack()
  return list[currentTrackIndex]
}

export const updateMetaData = async (
  musicInfo: LX.Player.MusicInfo,
  isPlay: boolean,
  lyric?: string,
  force = false
) => {
  if (!force && isPlay == state.isPlaying) {
    const duration = await TrackPlayer.getDuration()
    if (state.prevDuration != duration) {
      state.prevDuration = duration
      const trackInfo = await getCurrentTrack()
      if (trackInfo && musicInfo) {
        delayUpdateMusicInfo(musicInfo, lyric)
      }
    }
  } else {
    const [duration, trackInfo] = await Promise.all([TrackPlayer.getDuration(), getCurrentTrack()])
    state.prevDuration = duration
    if (trackInfo && musicInfo) {
      delayUpdateMusicInfo(musicInfo, lyric)
    }
  }
}

export const initTrackInfo = async (musicInfo: LX.Player.PlayMusic, mInfo: LX.Player.MusicInfo) => {
  const tracks = buildTracks(musicInfo)
  await TrackPlayer.add(tracks).then(() => list.push(...tracks))
  const queue = (await TrackPlayer.getQueue()) as LX.Player.Track[]
  await TrackPlayer.skip(queue.findIndex((t) => t.id == tracks[0].id))
  delayUpdateMusicInfo(mInfo)
}

const handlePlayMusic = async (
  musicInfo: LX.Player.PlayMusic,
  url: string,
  time: number,
  shouldPlay: () => boolean
) => {
  if (!shouldPlay()) return
  const tracks = buildTracks(musicInfo, url)
  const track = tracks[0]
  const currentTrackIndex = await TrackPlayer.getCurrentTrack()
  await TrackPlayer.add(tracks).then(() => list.push(...tracks))
  const queue = (await TrackPlayer.getQueue()) as LX.Player.Track[]
  await TrackPlayer.skip(queue.findIndex((t) => t.id == track.id))

  if (currentTrackIndex != null) await TrackPlayer.pause()
  if (!isTempTrack(track.id as string)) {
    if (currentTrackIndex != null || time) await TrackPlayer.seekTo(time)
    if (currentTrackIndex == null && global.lx.restorePlayInfo) {
      global.lx.restorePlayInfo = null
      await TrackPlayer.pause()
    } else if (shouldPlay()) {
      await TrackPlayer.play()
    }
  }

  if (queue.length > 2) {
    void TrackPlayer.remove(
      Array(queue.length - 2)
        .fill(null)
        .map((_, i) => i)
    ).then(() => {
      list.splice(0, list.length - 2)
    })
  }
}
let playPromise = Promise.resolve()
let actionId = Math.random()
export const playMusic = (
  musicInfo: LX.Player.PlayMusic,
  url: string,
  time: number,
  shouldPlay: () => boolean = () => true
) => {
  const id = (actionId = Math.random())
  void playPromise.finally(() => {
    if (id != actionId) return
    playPromise = handlePlayMusic(musicInfo, url, time, shouldPlay).catch((error: unknown) => {
      console.warn("[PLAYER] could not load track", error)
      global.app_event.error()
    })
  })
}

// let musicId = null
// let duration = 0
let prevArtwork: string | undefined
const updateMetaInfo = async (mInfo: LX.Player.MusicInfo, lyric?: string) => {
  const trackId = global.lx.playerTrackId
  const [playState, measuredDuration] = await Promise.all([
    TrackPlayer.getState(),
    TrackPlayer.getDuration().catch(() => 0),
  ])
  if (trackId !== global.lx.playerTrackId) return
  state.isPlaying = playState === State.Playing
  const duration = Number.isFinite(measuredDuration) && measuredDuration > 0 ? measuredDuration : 0
  state.prevDuration = duration
  let artwork = mInfo.pic ?? prevArtwork
  if (mInfo.pic) prevArtwork = mInfo.pic
  let mainTitle: string
  let artistText: string
  if (!state.isPlaying || lyric == null) {
    mainTitle = mInfo.name ?? 'Unknow'
    artistText = mInfo.singer ?? 'Unknow'
  } else {
    mainTitle = lyric
    artistText = `${mInfo.name}${mInfo.singer ? ` - ${mInfo.singer}` : ''}`
  }
  await TrackPlayer.updateNowPlayingMetadata(
    {
      title: mainTitle,
      artist: artistText,
      album: undefined, // Do not set subText to avoid duplicate song name in status bar
      artwork,
      duration,
    },
    state.isPlaying
  )

  const realSongName = mInfo.name ?? 'Unknow'
  const realSinger = mInfo.singer ?? ''
  const realAlbum = mInfo.album ?? ''
  void TrackPlayer.updateNowPlayingTitles(
    duration * 1000,
    realSongName,
    realSinger,
    realAlbum
  )

  // Update home screen widgets (4x1 & 4x2)
  const widgetTitle = mInfo.name ?? 'LX-X Music'
  const widgetArtist = mInfo.singer ?? '未在播放'
  const widgetAlbum = mInfo.album ?? ''
  widgetSyncInfo.title = widgetTitle
  widgetSyncInfo.artist = widgetArtist
  widgetSyncInfo.album = widgetAlbum
  widgetSyncInfo.artwork = artwork
  widgetSyncInfo.isPlaying = state.isPlaying
  widgetSyncInfo.trackId = trackId
  widgetSyncInfo.musicId = mInfo.id

  if (widgetSyncTimer != null) {
    BackgroundTimer.clearInterval(widgetSyncTimer)
    widgetSyncTimer = null
  }
  void syncWidgetNow()
  if (state.isPlaying) {
    widgetSyncTimer = BackgroundTimer.setInterval(() => {
      void syncWidgetNow()
    }, 1000)
  }
}

const debounceUpdateMetaInfoTools = {
  updateMetaPromise: Promise.resolve(),
  musicInfo: null as LX.Player.MusicInfo | null,
  debounce(fn: (musicInfo: LX.Player.MusicInfo, lyric?: string) => void | Promise<void>) {
    // let delayTimer = null
    let isDelayRun = false
    let timer: number | null = null
    let _musicInfo: LX.Player.MusicInfo | null = null
    let _lyric: string | undefined
    return (musicInfo: LX.Player.MusicInfo, lyric?: string) => {
      if (timer) {
        BackgroundTimer.clearTimeout(timer)
        timer = null
      }
      // if (delayTimer) {
      //   BackgroundTimer.clearTimeout(delayTimer)
      //   delayTimer = null
      // }
      if (isDelayRun) {
        _musicInfo = musicInfo
        _lyric = lyric
        timer = BackgroundTimer.setTimeout(() => {
          timer = null
          let musicInfo = _musicInfo
          let lyric = _lyric
          _musicInfo = null
          _lyric = undefined
          if (!musicInfo) return
          // isDelayRun = false
          void fn(musicInfo, lyric)
        }, 500)
      } else {
        isDelayRun = true
        void fn(musicInfo, lyric)
        BackgroundTimer.setTimeout(() => {
          // delayTimer = null
          isDelayRun = false
        }, 500)
      }
    }
  },
  init() {
    return this.debounce(async (musicInfo: LX.Player.MusicInfo, lyric?: string) => {
      this.musicInfo = musicInfo
      return this.updateMetaPromise.then(() => {
        if (this.musicInfo?.id === musicInfo.id) {
          this.updateMetaPromise = updateMetaInfo(musicInfo, lyric)
        }
      })
    })
  },
}

export const delayUpdateMusicInfo = debounceUpdateMetaInfoTools.init()
