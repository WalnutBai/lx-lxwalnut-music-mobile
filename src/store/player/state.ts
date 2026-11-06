export interface InitState {
  playMusicInfo: {
    musicInfo: LX.Player.PlayMusicInfo['musicInfo'] | null
    listId: LX.Player.PlayMusicInfo['listId'] | null
    /**
     * When the queue is not a list itself (single song played from a list, which then lands in
     * the temp list), record the list the song was picked from. It is only used for long-press
     * locate; `listId` stays the real playback queue.
     */
    sourceListId: string | null
    isTempPlay: boolean
    actualSource: string | null
  }
  playInfo: LX.Player.PlayInfo
  musicInfo: LX.Player.MusicInfo

  isPlay: boolean
  volume: number
  playRate: number
  statusText: string

  playedList: LX.Player.PlayMusicInfo[]
  tempPlayList: LX.Player.PlayMusicInfo[]

  loadErrorPicUrl: string

  progress: {
    nowPlayTime: number
    maxPlayTime: number
    progress: number
    nowPlayTimeStr: string
    maxPlayTimeStr: string
  }

  lastLyric: string | undefined
  playQuality: LX.Quality
}

const state: InitState = {
  playInfo: {
    playIndex: -1,
    playerListId: null,
    playerPlayIndex: -1,
  },
  playMusicInfo: {
    listId: null,
    musicInfo: null,
    sourceListId: null,
    isTempPlay: false,
    actualSource: null,
  },
  musicInfo: {
    id: null,
    pic: null,
    lrc: null,
    tlrc: null,
    rlrc: null,
    lxlrc: null,
    rawlrc: null,
    // url: null,
    name: '',
    alias: '',
    singer: '',
    album: '',
  },

  isPlay: false,
  volume: 1,
  playRate: 1,
  statusText: '',
  loadErrorPicUrl: '',

  playedList: [],
  tempPlayList: [],

  progress: {
    nowPlayTime: 0,
    maxPlayTime: 0,
    progress: 0,
    nowPlayTimeStr: '00:00',
    maxPlayTimeStr: '00:00',
  },

  lastLyric: undefined,
  playQuality: '320k',
}

export default state
