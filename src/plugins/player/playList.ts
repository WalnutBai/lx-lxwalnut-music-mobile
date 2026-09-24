import TrackPlayer, { State } from 'react-native-track-player'
import { updateWidget } from '@/utils/nativeModules/musicWidget'
import BackgroundTimer from 'react-native-background-timer'
import { defaultUrl } from '@/config'
import { btoa } from 'react-native-quick-base64'
// import { action as playerAction } from '@/store/modules/player'
import settingState from '@/store/setting/state'
import { webDAVLog } from '@/core/webdavMusic/logger'
import { getPosition, getDuration } from './utils'


const list: LX.Player.Track[] = []

const defaultUserAgent = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'
const wyStreamHeaders = {
  Referer: 'https://music.163.com/',
  Origin: 'https://music.163.com',
}
const httpRxp = /^(https?:\/\/.+|\/.+)/
const wyMediaUrlRxp = /^https?:\/\/(?:[^/]+\.)?music\.126\.net\//

// 将本地文件路径转成 Android 播放器可正确解析的 file:// URI。
// 必须对每一路径段做 percent-encode：否则文件名里的 %、(、)、空格、非 ASCII 字符
// 会被 Android 当作非法 URI（% 后必须跟两位十六进制）→ java.io.FileNotFoundException: Invalid file path。
// 在线 http(s) URL 原样返回，不受影响。
const toLocalFileUri = (path: string): string => {
  if (/^https?:\/\//.test(path)) return path
  const raw = path.startsWith('file://') ? path.slice('file://'.length) : path
  const encoded = raw.split('/').map((segment) => encodeURIComponent(segment)).join('/')
  return `file://${encoded}`
}

export const state = {
  isPlaying: false,
  prevDuration: -1,
}

// ---- 桌面小部件（4x1 / 4x2）同步：切歌/状态变化时立即推送，播放中每 5 秒推一次进度 ----
const widgetSyncInfo: {
  title: string
  artist: string
  album: string
  artwork: string | undefined
  isPlaying: boolean
} = {
  title: 'LX-X Music',
  artist: '未在播放',
  album: '',
  artwork: undefined,
  isPlaying: false,
}
let widgetSyncTimer: ReturnType<typeof BackgroundTimer.setInterval> | null = null

const syncWidgetNow = async () => {
  const [position, duration] = await Promise.all([
    getPosition().catch(() => 0),
    getDuration().catch(() => 0),
  ])
  void updateWidget(
    widgetSyncInfo.title,
    widgetSyncInfo.artist,
    widgetSyncInfo.album,
    widgetSyncInfo.isPlaying,
    widgetSyncInfo.artwork,
    position,
    duration,
  ).catch(() => { })
}

const formatMusicInfo = (musicInfo: LX.Player.PlayMusic) => {
  return 'progress' in musicInfo ? {
    id: musicInfo.id,
    pic: musicInfo.metadata.musicInfo.meta.picUrl,
    name: musicInfo.metadata.musicInfo.name,
    singer: musicInfo.metadata.musicInfo.singer,
    album: musicInfo.metadata.musicInfo.meta.albumName,
  } : {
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
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36 Edg/89.0.774.63',
    }
    return headers
  }
  if (source === 'qs') {
    return {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      Referer: 'https://www.qishui.com/',
    }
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
    result.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36 Edg/89.0.774.63'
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
  
  webDAVLog?.info('buildTrackExtra', { source, urlPrefix: url?.substring(0, 80), hasHeaders: !!result.headers, hasUserAgent: !!result.userAgent })
  
  return result
}

const buildTracks = (musicInfo: LX.Player.PlayMusic, url?: LX.Player.Track['url'], duration?: LX.Player.Track['duration']): LX.Player.Track[] => {
  const mInfo = formatMusicInfo(musicInfo)
  const track = [] as LX.Player.Track[]
  const album = mInfo.album || undefined
  const artwork = mInfo.pic && httpRxp.test(mInfo.pic) ? mInfo.pic : undefined
  const extra = typeof url === 'string' ? buildTrackExtra(musicInfo, url) : {}
  if (url) {
    const trackUrl = toLocalFileUri(url)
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
  // console.log('buildTrack', musicInfo.name, url)
}

// const buildTrack = (musicInfo: LX.Player.PlayMusic, url: LX.Player.Track['url'], duration?: LX.Player.Track['duration']): LX.Player.Track => {
//   const mInfo = formatMusicInfo(musicInfo)
//   const isShowNotificationImage = settingState.setting['player.isShowNotificationImage']
//   const album = mInfo.album || undefined
//   const artwork = isShowNotificationImage && mInfo.pic && httpRxp.test(mInfo.pic) ? mInfo.pic : undefined
//   return url
//     ? {
//         id: `${mInfo.id}__//${Math.random()}__//${url}`,
//         url,
//         title: mInfo.name || 'Unknow',
//         artist: mInfo.singer || 'Unknow',
//         album,
//         artwork,
//         userAgent: defaultUserAgent,
//         musicId: `${mInfo.id}`,
//         original: { ...musicInfo },
//         duration,
//       }
//     : {
//         id: `${mInfo.id}__//${Math.random()}__//default`,
//         url: defaultUrl,
//         title: mInfo.name || 'Unknow',
//         artist: mInfo.singer || 'Unknow',
//         album,
//         artwork,
//         musicId: `${mInfo.id}`,
//         original: { ...musicInfo },
//         duration: 0,
//       }
// }

export const isTempTrack = (trackId: string) => /\/\/default$/.test(trackId)


export const getCurrentTrackId = async () => {
  const currentTrackIndex = await TrackPlayer.getCurrentTrack()
  return list[currentTrackIndex]?.id
}
export const getCurrentTrack = async () => {
  const currentTrackIndex = await TrackPlayer.getCurrentTrack()
  return list[currentTrackIndex]
}

export const updateMetaData = async (musicInfo: LX.Player.MusicInfo, isPlay: boolean, lyric?: string, force = false) => {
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
  const queue = await TrackPlayer.getQueue() as LX.Player.Track[]
  await TrackPlayer.skip(queue.findIndex(t => t.id == tracks[0].id))
  delayUpdateMusicInfo(mInfo)
}


const handlePlayMusic = async (musicInfo: LX.Player.PlayMusic, url: string, time: number) => {
  // Bridge step timings: each TrackPlayer call is a native round trip; a slow step
  // widens the window where user input queues up behind the toggle chain.
  const queueLogT0 = Date.now()
  const queueLogLast = { t: queueLogT0 }
  const queueMark = (step: string) => {
    const now = Date.now()
    console.log('[PLAYER_QUEUE]', musicInfo.id, step, `+${now - queueLogLast.t}ms`, `total ${now - queueLogT0}ms`)
    queueLogLast.t = now
  }
  const tracks = buildTracks(musicInfo, url)
  const track = tracks[0]
  queueMark('buildTracks')
  const currentTrackIndex = await TrackPlayer.getCurrentTrack()
  queueMark('getCurrentTrack')
  await TrackPlayer.add(tracks).then(() => list.push(...tracks))
  queueMark('add')
  const queue = await TrackPlayer.getQueue() as LX.Player.Track[]
  queueMark('getQueue')
  await TrackPlayer.skip(queue.findIndex(t => t.id == track.id))
  queueMark('skip')

  if (currentTrackIndex == null) {
    if (!isTempTrack(track.id as string)) {
      if (time) await TrackPlayer.seekTo(time)
      queueMark('seekTo')
      if (global.lx.restorePlayInfo) {
        await TrackPlayer.pause()
        queueMark('pause')
        global.lx.restorePlayInfo = null
      } else {
        await TrackPlayer.play()
        queueMark('play')
      }
    }
  } else {
    await TrackPlayer.pause()
    queueMark('pause')
    if (!isTempTrack(track.id as string)) {
      await TrackPlayer.seekTo(time)
      queueMark('seekTo')
      await TrackPlayer.play()
      queueMark('play')
    }
  }

  if (queue.length > 2) {
    void TrackPlayer.remove(Array(queue.length - 2).fill(null).map((_, i) => i)).then(() => {
      list.splice(0, list.length - 2)
      queueMark('remove')
    })
  }
  queueMark('done')
}
let playPromise = Promise.resolve()
let actionId = Math.random()
export const playMusic = (musicInfo: LX.Player.PlayMusic, url: string, time: number) => {
  const id = actionId = Math.random()
  void playPromise.finally(() => {
    if (id != actionId) return
    playPromise = handlePlayMusic(musicInfo, url, time)
  })
}

// let musicId = null
// let duration = 0
let prevArtwork: string | undefined
const updateMetaInfo = async (mInfo: LX.Player.MusicInfo, lyric?: string) => {
  state.isPlaying = await TrackPlayer.getState() == State.Playing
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
  await TrackPlayer.updateNowPlayingMetadata({
    title: mainTitle,
    artist: artistText,
    album: undefined, // Do not set subText to avoid duplicate song name in status bar
    artwork,
    duration: state.prevDuration || 0,
  }, state.isPlaying)

  const realSongName = mInfo.name ?? 'Unknow'
  const realSinger = mInfo.singer ?? ''
  const realAlbum = mInfo.album ?? ''
  void TrackPlayer.updateNowPlayingTitles(
    (state.prevDuration || 0) * 1000,
    realSongName,
    realSinger,
    realAlbum,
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

  if (widgetSyncTimer != null) {
    BackgroundTimer.clearInterval(widgetSyncTimer)
    widgetSyncTimer = null
  }
  void syncWidgetNow()
  if (state.isPlaying) {
    // 进度条没有独立时钟，全靠 JS 推送驱动：5s 一跳用户看到的是"一帧一帧闪到末尾"，
    // 压到 1s 后 226dp 宽进度条每步只移 ~1.25dp（按 3 分钟歌），肉眼接近连续。
    widgetSyncTimer = BackgroundTimer.setInterval(() => { void syncWidgetNow() }, 1000)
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
      // console.log('debounceUpdateMetaInfoTools', musicInfo)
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
        // console.log('run')
        if (this.musicInfo?.id === musicInfo.id) {
          this.updateMetaPromise = updateMetaInfo(musicInfo, lyric)
        }
      })
    })
  },
}

export const delayUpdateMusicInfo = debounceUpdateMetaInfoTools.init()

// export const delayUpdateMusicInfo = ((fn, delay = 800) => {
//   let delayTimer = null
//   let isDelayRun = false
//   let timer = null
//   let _track = null
//   return track => {
//     _track = track
//     if (timer) {
//       BackgroundTimer.clearTimeout(timer)
//       timer = null
//     }
//     if (isDelayRun) {
//       if (delayTimer) {
//         BackgroundTimer.clearTimeout(delayTimer)
//         delayTimer = null
//       }
//       timer = BackgroundTimer.setTimeout(() => {
//         timer = null
//         let track = _track
//         _track = null
//         isDelayRun = false
//         fn(track)
//       }, delay)
//     } else {
//       isDelayRun = true
//       fn(track)
//       delayTimer = BackgroundTimer.setTimeout(() => {
//         delayTimer = null
//         isDelayRun = false
//       }, 500)
//     }
//   }
// })(track => {
//   console.log('+++++delayUpdateMusicPic+++++', track.artwork)
//   updateMetaInfo(track)
// })
