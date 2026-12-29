import playerActions from '@/store/player/action'
import playerState from '@/store/player/state'

import { getListMusicSync } from '@/utils/listManage'
import { setProgress } from '@/core/player/progress'
import { LIST_IDS, MUSIC_TOGGLE_MODE } from '@/config/constant'
import settingState from '@/store/setting/state'
import listState from '@/store/list/state'
import { updateSetting } from '@/core/common'
import { logPlayback } from '@/core/listLocateLog'

export const setMusicInfo = (musicInfo: Partial<LX.Player.MusicInfo>) => {
  playerActions.setMusicInfo(musicInfo)
}

export const setLoadErrorPicUrl = (url: string) => {
  playerActions.setLoadErrorPicUrl(url)
}

export const setLastLyric = (lrc?: string) => {
  playerActions.setLastLyric(lrc)
}

export const setPlayListId = (listId: string | null) => {
  playerActions.setPlayListId(listId)
}

export const updatePlayIndex = () => {
  const indexInfo = getPlayIndex(
    playerState.playMusicInfo.listId,
    playerState.playMusicInfo.musicInfo,
    playerState.playMusicInfo.isTempPlay
  )
  // console.log('indexInfo', indexInfo)
  playerActions.updatePlayIndex(indexInfo.playIndex, indexInfo.playerPlayIndex)
  return indexInfo
}

const getPlayIndex = (
  listId: string | null,
  musicInfo: LX.Download.ListItem | LX.Music.MusicInfo | null,
  isTempPlay: boolean
): {
  playIndex: number
  playerPlayIndex: number
} => {
  const { playInfo } = playerState
  const playerList = getListMusicSync(playInfo.playerListId)

  // if (listIndex < 0) throw new Error('music info not found')
  // playInfo.playIndex = listIndex

  let playIndex = -1
  let playerPlayIndex = -1
  if (playerList.length) {
    playerPlayIndex = Math.min(playInfo.playerPlayIndex, playerList.length - 1)
  }

  const list = getListMusicSync(listId)
  if (list.length && musicInfo) {
    const currentId = musicInfo.id
    playIndex = list.findIndex((m) => m.id == currentId)
    if (!isTempPlay) {
      if (playIndex < 0) {
        playerPlayIndex = playerPlayIndex < 1 ? list.length - 1 : playerPlayIndex - 1
      } else {
        playerPlayIndex = playIndex
      }
    }
  }

  return {
    playIndex,
    playerPlayIndex,
  }
}

const resetPlayerMusicInfo = () => {
  setMusicInfo({
    id: null,
    pic: null,
    lrc: null,
    tlrc: null,
    rlrc: null,
    lxlrc: null,
    rawlrc: null,
    name: '',
    singer: '',
    album: '',
  })
}

const setPlayerMusicInfo = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem | null) => {
  if (musicInfo) {
    const onlineMusicInfo =
      'progress' in musicInfo
        ? musicInfo.metadata.musicInfo
        : (musicInfo as LX.Music.MusicInfoOnline)

    setMusicInfo(
      'progress' in musicInfo
        ? {
            id: musicInfo.id,
            pic: musicInfo.metadata.musicInfo.meta.picUrl,
            name: musicInfo.metadata.musicInfo.name,
            alias: musicInfo.metadata.musicInfo.alias,
            singer: musicInfo.metadata.musicInfo.singer,
            album: musicInfo.metadata.musicInfo.meta.albumName ?? '',
            artists: musicInfo.metadata.musicInfo.artists,
            lrc: null,
            tlrc: null,
            rlrc: null,
            lxlrc: null,
            rawlrc: null,
          }
        : {
            id: musicInfo.id,
            pic: musicInfo.meta.picUrl,
            name: musicInfo.name,
            alias: musicInfo.alias,
            singer: musicInfo.singer,
            album: musicInfo.meta.albumName ?? '',
            artists: onlineMusicInfo.artists,
            lrc: null,
            tlrc: null,
            rlrc: null,
            lxlrc: null,
            rawlrc: null,
          }
    )
  } else resetPlayerMusicInfo()
}

/**
 * Set right before a "single song" play so the next `setPlayMusicInfo` remembers which
 * playlist the song was picked from (the queue itself becomes the temp list).
 */
let pendingSourceListId: string | null = null

export const setPlaySourceListId = (listId: string | null) => {
  pendingSourceListId = listId
}

/** Playlist the current song was picked from, null when it plays from its own queue. */
export const getPlayingSourceListId = (): string | null =>
  playerState.playMusicInfo.sourceListId ?? null

export const setPlayMusicInfo = (
  listId: string | null,
  musicInfo: LX.Download.ListItem | LX.Music.MusicInfo | null,
  isTempPlay: boolean = false
) => {
  const sourceListId = pendingSourceListId
  playerActions.setPlayMusicInfo(listId, musicInfo, isTempPlay, sourceListId)
  pendingSourceListId = null
  setPlayerMusicInfo(musicInfo)

  if (settingState.setting['player.togglePlayMethod'] === 'heartbeat') {
    if (listId !== LIST_IDS.TEMP || listState.tempListMeta.id !== 'heartbeat') {
      updateSetting({ 'player.togglePlayMethod': MUSIC_TOGGLE_MODE.listLoop })
    }
  }

  setProgress(0, 0)

  if (musicInfo == null) {
    playerActions.updatePlayIndex(-1, -1)
    setPlayListId(null)
    logPlayback(listId, null, -1, sourceListId)
  } else {
    const { playIndex, playerPlayIndex } = getPlayIndex(listId, musicInfo, isTempPlay)

    playerActions.updatePlayIndex(playIndex, playerPlayIndex)
    logPlayback(listId, musicInfo, playIndex, sourceListId)
    global.app_event.musicToggled()
  }
}

export const getList = (listId: string | null): LX.Music.MusicInfo[] | LX.Download.ListItem[] => {
  // return listId == LIST_ID_DOWNLOAD ? downloadList : getListMusicSync(listId)
  return listId == LIST_IDS.DOWNLOAD ? [] : getListMusicSync(listId)
}
