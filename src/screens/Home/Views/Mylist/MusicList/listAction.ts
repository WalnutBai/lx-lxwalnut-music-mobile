import musicSdk from '@/utils/musicSdk'
import RNFetchBlob from 'rn-fetch-blob'
import playerState from '@/store/player/state'
import playerActions from '@/store/player/action'
import settingState from '@/store/setting/state'
import { setMusicUrl, stop } from '@/core/player/player'

import {
  addListMusics,
  removeListMusics,
  updateListMusicPosition,
  updateListMusics,
} from '@/core/list'
import { playList, playListById, playNext } from '@/core/player/player'
import { addTempPlayList } from '@/core/player/tempPlayList'

import { filterFileName, similar, sortInsert, toOldMusicInfo } from '@/utils'
import { confirmDialog, openUrl, shareMusic, toast } from '@/utils/tools'
import { addDislikeInfo, hasDislike } from '@/core/dislikeList'

import { type SelectInfo } from './ListMenu'
import { type Metadata } from '@/components/MetadataEditModal'

import { getFileExtension, getFileExtensionFromUrl } from './download/utils'
import { mergeLyrics } from './download/lrcTool'

import { getListMusicSync } from '@/utils/listManage'
import { requestStoragePermission } from '@/utils/tools'
import { getMusicUrl, getLyricInfo, getPicUrl } from '@/core/music/online'
import { writeMetadata, writePic, writeLyric } from '@/utils/localMediaMetadata'
import { downloadFile, writeFile } from '@/utils/fs'

import { getAllKeys, removeDataMultiple } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'
import { MusicMetadata } from 'react-native-local-media-metadata'
export const handlePlay = (listId: SelectInfo['listId'], index: SelectInfo['index']) => {
  void playList(listId, index)
}
export const handlePlayLater = (
  listId: SelectInfo['listId'],
  musicInfo: SelectInfo['musicInfo'],
  selectedList: SelectInfo['selectedList'],
  onCancelSelect: () => void
) => {
  if (selectedList.length) {
    addTempPlayList(selectedList.map((s) => ({ listId, musicInfo: s })))
    onCancelSelect()
  } else {
    addTempPlayList([{ listId, musicInfo }])
  }
}

export const handleRemove = (
  listId: SelectInfo['listId'],
  musicInfo: SelectInfo['musicInfo'],
  selectedList: SelectInfo['selectedList'],
  onCancelSelect: () => void
) => {
  if (selectedList.length) {
    void confirmDialog({
      message: global.i18n.t('list_remove_music_multi_tip', { num: selectedList.length }),
      confirmButtonText: global.i18n.t('list_remove_tip_button'),
    }).then((isRemove) => {
      if (!isRemove) return
      void removeListMusics(
        listId,
        selectedList.map((s) => s.id)
      )
      onCancelSelect()
    })
  } else {
    void removeListMusics(listId, [musicInfo.id])
  }
}

export const handleUpdateMusicPosition = (
  position: number,
  listId: SelectInfo['listId'],
  musicInfo: SelectInfo['musicInfo'],
  selectedList: SelectInfo['selectedList'],
  onCancelSelect: () => void
) => {
  if (selectedList.length) {
    void updateListMusicPosition(
      listId,
      position,
      selectedList.map((s) => s.id)
    )
    onCancelSelect()
  } else {
    void updateListMusicPosition(listId, position, [musicInfo.id])
  }
}

export const handleUpdateMusicInfo = (
  listId: SelectInfo['listId'],
  musicInfo: LX.Music.MusicInfoLocal,
  newInfo: Metadata
) => {
  void updateListMusics([
    {
      id: listId,
      musicInfo: {
        ...musicInfo,
        name: newInfo.name,
        singer: newInfo.singer,
        meta: {
          ...musicInfo.meta,
          albumName: newInfo.albumName,
        },
      },
    },
  ])
}

export const handleShare = (musicInfo: SelectInfo['musicInfo']) => {
  shareMusic(
    settingState.setting['common.shareType'],
    settingState.setting['download.fileName'],
    musicInfo
  )
}

export const searchListMusic = (list: LX.Music.MusicInfo[], text: string) => {
  const fullMathNameResults = new Set<LX.Music.MusicInfo>()
  const fullMathSingerResults = new Set<LX.Music.MusicInfo>()
  const fullMathAlbumResults = new Set<LX.Music.MusicInfo>()
  const textLower = text.toLowerCase()
  for (const mInfo of list) {
    if (mInfo.name?.toLowerCase().includes(textLower)) {
      fullMathNameResults.add(mInfo)
    } else if (mInfo.singer?.toLowerCase().includes(textLower)) {
      fullMathSingerResults.add(mInfo)
    } else if (mInfo.meta.albumName?.toLowerCase().includes(textLower)) {
      fullMathAlbumResults.add(mInfo)
    }
  }
  let result: LX.Music.MusicInfo[] = []
  let rxp = new RegExp(
    text
      .split('')
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/, '\\$&'))
      .join('.*') + '.*',
    'i'
  )
  for (const mInfo of list) {
    if (
      fullMathNameResults.has(mInfo) ||
      fullMathSingerResults.has(mInfo) ||
      fullMathAlbumResults.has(mInfo)
    )
      continue

    const str = `${mInfo.name}${mInfo.singer}${mInfo.meta.albumName ? mInfo.meta.albumName : ''}`
    if (rxp.test(str)) result.push(mInfo)
  }

  const sortedList: Array<{ num: number; data: LX.Music.MusicInfo }> = []

  for (const mInfo of result) {
    sortInsert(sortedList, {
      num: similar(
        text,
        `${mInfo.name}${mInfo.singer}${mInfo.meta.albumName ? mInfo.meta.albumName : ''}`
      ),
      data: mInfo,
    })
  }
  return [
    ...fullMathNameResults.values(),
    ...fullMathSingerResults.values(),
    ...fullMathAlbumResults.values(),
    ...sortedList.map((item) => item.data).reverse(),
  ]
}

export const handleShowMusicSourceDetail = async (minfo: SelectInfo['musicInfo']) => {
  const url = musicSdk[minfo.source as LX.OnlineSource]?.getMusicDetailPageUrl(
    toOldMusicInfo(minfo)
  )
  if (!url) return
  void openUrl(url)
}

export const handleDislikeMusic = async (musicInfo: SelectInfo['musicInfo']) => {
  const confirm = await confirmDialog({
    message: musicInfo.singer
      ? global.i18n.t('lists_dislike_music_singer_tip', {
          name: musicInfo.name,
          singer: musicInfo.singer,
        })
      : global.i18n.t('lists_dislike_music_tip', { name: musicInfo.name }),
    cancelButtonText: global.i18n.t('cancel_button_text_2'),
    confirmButtonText: global.i18n.t('confirm_button_text'),
    bgClose: false,
  })
  if (!confirm) return
  await addDislikeInfo([{ name: musicInfo.name, singer: musicInfo.singer }])
  toast(global.i18n.t('lists_dislike_music_add_tip'))
  if (hasDislike(playerState.playMusicInfo.musicInfo)) {
    void playNext(true)
  }
}

export const handleToggleSource = async (
  listId: string,
  musicInfo: LX.Music.MusicInfo,
  toggleMusicInfo: LX.Music.MusicInfoOnline
) => {
  const list = getListMusicSync(listId)
  const oldId = musicInfo.id
  let oldIdx = list.findIndex((m) => m.id == oldId)
  if (oldIdx < 0) {
    void addListMusics(listId, [toggleMusicInfo], settingState.setting['list.addMusicLocationType'])
    return true
  }
  const id = toggleMusicInfo.id
  const index = list.findIndex((m) => m.id == id)
  const removeIds = [oldId]
  if (index > -1) {
    if (
      !(await confirmDialog({
        message: global.i18n.t('music_toggle__duplicate_tip'),
        cancelButtonText: global.i18n.t('dialog_cancel'),
        confirmButtonText: global.i18n.t('dialog_confirm'),
      }))
    )
      return false
    removeIds.push(id)
  }
  void removeListMusics(listId, removeIds).then(async () => {
    await addListMusics(listId, [toggleMusicInfo], 'bottom')
    if (index != -1 && index < oldIdx) oldIdx--
    await updateListMusicPosition(listId, oldIdx, [id])
    if (
      playerState.playMusicInfo.listId == listId &&
      playerState.playMusicInfo.musicInfo?.id == oldId
    ) {
      void playListById(listId, toggleMusicInfo.id)
    }
  })
  return true
}

export const handleDownload = async (musicInfo: LX.Music.MusicInfo, quality: LX.Quality) => {
  try {
    await requestStoragePermission()
    try {
      let url = await getMusicUrl({
        // @ts-ignore
        musicInfo,
        quality,
        isRefresh: true,
      })
      const extension = getFileExtension(quality)
      let fileName = settingState.setting['download.fileName']
        .replace('歌名', musicInfo.name)
        .replace('歌手', musicInfo.singer)

      fileName = filterFileName(fileName)

      const downloadDir =
        settingState.setting['download.path'] || RNFetchBlob.fs.dirs.MusicDir + '/LX-X Music'
      const path = `${downloadDir}/${fileName}.${extension}`

      const downloader = RNFetchBlob.config({
        fileCache: true,
        path: path,
        // addAndroidDownloads: {
        //   useDownloadManager: true,
        //   notification: true,
        //   path: path,
        //   title: `${musicInfo.name} - ${musicInfo.singer}`,
        // },
      })
      const headers =
        musicInfo.source === 'wy'
          ? { 'User-Agent': '' }
          : {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
            }
      const data = await downloader.fetch('GET', url, headers)
      const filePath = data.path()

      toast(global.i18n.t('download_success_writing_metadata', { name: fileName }), 'short')

      if (settingState.setting['download.writeMetadata']) {
        try {
          const metadata: {
            name: string
            singer: string
            albumName?: string
            year?: string
          } = {
            name: musicInfo.name,
            singer: musicInfo.singer,
            albumName: musicInfo.meta.albumName,
          }

          if (musicInfo.releaseDate) {
            const yearMatch = musicInfo.releaseDate.match(/^(\d{4})/)
            if (yearMatch) {
              metadata.year = yearMatch[1]
            }
          }

          await writeMetadata(filePath, <MusicMetadata>metadata, true)
          try {
            const tempPath = filePath + '.tmp'
            await RNFetchBlob.fs.mv(filePath, tempPath)
            await RNFetchBlob.fs.scanFile([{ path: filePath }])
            await RNFetchBlob.fs.mv(tempPath, filePath)
            await RNFetchBlob.fs.scanFile([{ path: filePath }])
            console.log('Media store updated successfully.')
          } catch (err) {
            console.error(
              'Failed to force update media store:',
              err instanceof Error ? err.message : err
            )
            await RNFetchBlob.fs.scanFile([{ path: filePath }])
          }
          toast(global.i18n.t('write_tag_success'), 'short')
        } catch (err) {
          console.log(err instanceof Error ? err.message : err)
          toast(global.i18n.t('write_metadata_failed', { name: fileName }), 'short')
        }
      }

      if (
        settingState.setting['download.writeLyric'] ||
        settingState.setting['download.writeRomaLyric'] ||
        settingState.setting['download.writeEmbedLyric']
      ) {
        try {
          const lyrics = await getLyricInfo({
            musicInfo: musicInfo as LX.Music.MusicInfoOnline,
            isRefresh: true,
          })
          const tasks = []
          const baseFilePath = filePath.substring(0, filePath.lastIndexOf('.'))
          if (settingState.setting['download.writeEmbedLyric']) {
            const embedLyricContent = mergeLyrics(lyrics.lyric, lyrics.tlyric, null)
            if (embedLyricContent) {
              tasks.push(writeLyric(filePath, embedLyricContent))
            }
          } else if (
            settingState.setting['download.writeLyric'] ||
            settingState.setting['download.writeRomaLyric']
          ) {
            const romaLyric = settingState.setting['download.writeRomaLyric'] ? lyrics.rlyric : null
            const finalLyricContent = mergeLyrics(lyrics.lyric, lyrics.tlyric, romaLyric)

            if (finalLyricContent) {
              tasks.push(writeFile(`${baseFilePath}.lrc`, finalLyricContent))
            }
          }

          if (tasks.length) {
            await Promise.all(tasks)
            toast(global.i18n.t('write_lyric_success'), 'short')
          }
        } catch (err) {
          console.log(err instanceof Error ? err.message : err)
          toast(global.i18n.t('write_lyric_failed', { name: fileName }), 'short')
        }
      }

      if (settingState.setting['download.writePicture']) {
        try {
          const picUrl = await getPicUrl({
            // @ts-ignore
            musicInfo: musicInfo,
          })
          // console.log(picUrl)
          const extension = getFileExtensionFromUrl(picUrl)
          const picPath = `${downloadDir}/temp.${extension}`
          downloadFile(picUrl, picPath)
          await writePic(filePath, picPath)
          await RNFetchBlob.fs.unlink(picPath)
          toast(global.i18n.t('write_cover_success'), 'short')
        } catch (err) {
          console.log(err instanceof Error ? err.message : err)
          toast(global.i18n.t('write_cover_failed', { name: fileName }), 'short')
        }
      }
      toast(global.i18n.t('file_path_tip', { path: filePath }), 'long')
    } catch (e) {
      console.log(e instanceof Error ? e.message : e)
      toast(global.i18n.t('download_failed_colon', { message: String(e) }))
    }
  } catch (e) {
    console.log(e instanceof Error ? e.message : e)
    return await Promise.reject(e ?? global.i18n.t('permission_required_fail'))
  }
}

export const handleClearMusicCache = async (musicInfo: LX.Music.MusicInfo) => {
  const musicId = musicInfo.id

  try {
    const prefix = storageDataPrefix.musicUrl
    const allKeys = await getAllKeys()
    const cacheKeys = allKeys.filter((key) => key.startsWith(`${prefix}${musicId}_`))

    if (cacheKeys.length > 0) {
      await removeDataMultiple(cacheKeys)
    }

    const isCurrentPlaying = playerState.playMusicInfo.musicInfo?.id === musicId

    if (isCurrentPlaying) {
      toast(global.i18n.t('cache_cleared_reloading'))

      const lyricPrefix = storageDataPrefix.lyric
      const lyricKeys = allKeys.filter((key) => key.startsWith(`${lyricPrefix}${musicId}`))
      if (lyricKeys.length > 0) {
        await removeDataMultiple(lyricKeys)
      }

      try {
        global.app_event.musicToggled()
        setMusicUrl(musicInfo, true)

        try {
          await stop()
        } catch {
          /* ignore */
        }

        void getLyricInfo({ musicInfo: musicInfo as any, isRefresh: true })
          .then((lyricInfo) => {
            if (playerState.playMusicInfo.musicInfo?.id !== musicId) return
            playerActions.setMusicInfo({
              lrc: lyricInfo.lyric,
              tlrc: lyricInfo.tlyric,
              lxlrc: lyricInfo.lxlyric,
              rlrc: lyricInfo.rlyric,
              rawlrc: lyricInfo.rawlrcInfo.lyric,
            })
            global.app_event.lyricUpdated()
          })
          .catch(() => {})
      } catch {
        toast(global.i18n.t('cache_cleared_reload_failed'))
      }
    } else {
      toast(global.i18n.t('setting_other_cache_clear_success_tip'))
    }
  } catch {
    toast(global.i18n.t('cache_clear_failed'))
  }
}
