import { readMetadata } from '@/utils/localMediaMetadata'
import { detectLocalQuality } from '@/utils/localAudioQuality'
import { handleImportList } from '@/screens/Home/Views/Setting/settings/Backup/actions'
import { handleImportLocalFiles } from '@/screens/Home/Views/Setting/settings/Basic/UserApiEditModal/action'
import { type FileType } from '@/utils/fs'
import { confirmDialog } from '@/utils/tools'
import playerState from '@/store/player/state'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { LIST_IDS } from '@/config/constant'
import { playNext } from '@/core/player/player'
import {
  buildLocalMusicInfo,
  buildLocalMusicInfoByFilePath,
} from '@/screens/Home/Views/Mylist/MyList/listAction'

export const handleFileLXMCAction = async (file: FileType) => {
  console.log(
    `[LIST_IMPORT] event=deeplink_lxmc name=${file.name} path=${file.path} uri=${(file as any).uri ?? 'none'}`
  )
  if (
    !(await confirmDialog({
      message: global.i18n.t('deep_link_file_lxmc_confirm_tip', { name: file.name }),
    }))
  ) {
    return
  }

  handleImportList(file.path, {
    lists: true,
    playStats: true,
    downloadTasks: false,
    settings: true,
    userApis: true,
    themes: true,
    images: true,
    cookies: true,
    webAccounts: true,
  })
}

export const handleFileMusicAction = async (file: FileType) => {
  console.log(
    `[DEEPLINK][music] start filePath=${file.path} name=${file.name ?? 'none'} mime=${file.mimeType ?? 'none'} size=${file.size ?? 0}`
  )
  const info = await readMetadata(file.path).catch((err: unknown) => {
    console.log(
      `[DEEPLINK][music] metadata_failed reason=${err instanceof Error ? err.message : String(err)}`
    )
    return null
  })
  const isPlaying = !!playerState.playMusicInfo.musicInfo
  const musicInfo = info
    ? buildLocalMusicInfo(file.path, info)
    : buildLocalMusicInfoByFilePath(file)
  const quality = await detectLocalQuality(file.path, info?.type)
  if (quality) musicInfo.meta.quality = quality
  console.log(
    `[DEEPLINK][music] queued id=${musicInfo.id} name="${musicInfo.name}" singer="${musicInfo.singer}" interval=${musicInfo.interval ?? 'none'} quality=${quality ?? 'unknown'} metadata=${info ? 'yes' : 'no'}`
  )
  addTempPlayList([{ listId: LIST_IDS.PLAY_LATER, musicInfo, isTop: true }])
  console.log(
    `[DEEPLINK][music] temp_list_added playing_before=${isPlaying} action=${isPlaying ? 'play_next' : 'auto_start'}`
  )
  if (isPlaying) void playNext()
}

export const handleFileJSAction = async (file: FileType) => {
  if (
    !(await confirmDialog({
      message: global.i18n.t('deep_link_file_js_confirm_tip', { name: file.name }),
    }))
  )
    return

  void handleImportLocalFiles([file.path])
}
