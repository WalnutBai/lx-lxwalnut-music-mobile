import { readMetadata } from '@/utils/localMediaMetadata'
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
  console.log(`[LIST_IMPORT] event=deeplink_lxmc name=${file.name} path=${file.path} uri=${(file as any).uri ?? 'none'}`)
  if (
    !(await confirmDialog({
      message: global.i18n.t('deep_link_file_lxmc_confirm_tip', { name: file.name }),
    }))
  ) {
    console.log(`[LIST_IMPORT] event=deeplink_lxmc_cancelled`)
    return
  }

  // deeplink 入口没有设置界面的勾选项，显式传入全量选择的 selection
  //（此前漏传导致 importPlayList 里 selection.lists 直接 TypeError，打开方式导入必炸）
  handleImportList(file.path, {
    lists: true,
    playStats: true,
    downloadTasks: true,
    settings: true,
    themes: true,
    images: true,
    cookies: true,
    webAccounts: true,
  })
}

export const handleFileMusicAction = async (file: FileType) => {
  const info = await readMetadata(file.path)
  const isPlaying = !!playerState.playMusicInfo.musicInfo
  const musicInfo = info
    ? buildLocalMusicInfo(file.path, info)
    : buildLocalMusicInfoByFilePath(file)
  console.log(musicInfo)
  addTempPlayList([{ listId: LIST_IDS.PLAY_LATER, musicInfo, isTop: true }])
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
