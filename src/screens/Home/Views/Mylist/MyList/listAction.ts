import {
  addListMusics,
  getListMusics,
  removeListMusics,
  removeUserList,
  setFetchingListStatus,
  updateListMusics,
} from '@/core/list'
import { confirmDialog, handleReadFile, handleSaveFile, showImportTip, toast } from '@/utils/tools'
import syncSourceList from '@/core/syncSourceList'
import { log } from '@/utils/log'
import { filterFileName, filterMusicList, formatPlayTime2, toNewMusicInfo } from '@/utils'
import { handleImportListPart } from '@/screens/Home/Views/Setting/settings/Backup/actions'
import {
  readMetadata,
  scanAudioFiles,
  type MusicMetadataFull,
  readPic,
} from '@/utils/localMediaMetadata'
import settingState from '@/store/setting/state'
import BackgroundTimer from 'react-native-background-timer'
import { type FileType } from '@/utils/fs'

export const handleRemove = (listInfo: LX.List.UserListInfo) => {
  void confirmDialog({
    message: global.i18n.t('list_remove_tip', { name: listInfo.name }),
    confirmButtonText: global.i18n.t('list_remove_tip_button'),
  }).then((isRemove) => {
    if (!isRemove) return
    void removeUserList([listInfo.id])
  })
}

const readListData = async (path: string) => {
  let configData: any
  console.log(`[LIST_IMPORT] stage=entry path=${path}`)
  try {
    configData = await handleReadFile(path)
    console.log(`[LIST_IMPORT] stage=read_done type=${configData?.type}`)
  } catch (error: any) {
    console.error(`[LIST_IMPORT] stage=read_failed path=${path}`, error?.stack ?? error)
    log.error(
      `LIBRARY list_import_read_failed path=${path} stage=read_file reason=${error?.message ?? 'unknown'}`
    )
    throw error
  }
  let listData: LX.ConfigFile.MyListInfoPart['data']
  switch (configData.type) {
    case 'playListPart':
      listData = configData.data
      console.log(`[LIST_IMPORT] stage=convert_v1 rawCount=${listData.list?.length}`)
      listData.list = filterMusicList(listData.list.map((m) => toNewMusicInfo(m)))
      console.log(`[LIST_IMPORT] stage=convert_v1_done count=${listData.list.length}`)
      break
    case 'playListPart_v2':
      listData = configData.data
      console.log(
        `[LIST_IMPORT] stage=convert_v2 count=${listData.list?.length} id=${listData.id} name=${listData.name}`
      )
      break
    default:
      console.warn(`[LIST_IMPORT] stage=unsupported_type type=${configData?.type as string}`)
      showImportTip(configData.type as string)
      return null
  }
  console.log(
    `[LIST_IMPORT] stage=list_ready id=${listData.id} name=${listData.name} count=${listData.list.length}`
  )
  return listData
}

export const handleImport = (path: string, position: number) => {
  console.log(`[LIST_IMPORT] event=import_start position=${position}`)
  toast(global.i18n.t('setting_backup_part_import_list_tip_unzip'))
  void readListData(path)
    .then(async (listData) => {
      if (listData == null) return
      console.log(`[LIST_IMPORT] event=dispatch_import listId=${listData.id} position=${position}`)
      void handleImportListPart(listData, position)
    })
    .catch((err) => {
      console.error(`[LIST_IMPORT] event=import_failed path=${path}`, err?.stack ?? err)
      log.error(
        `LIBRARY list_import_failed path=${path} stage=import reason=${err?.message ?? 'unknown'}`
      )
      toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
    })
}

const exportList = async (listInfo: LX.List.MyListInfo, path: string) => {
  const data = JSON.parse(
    JSON.stringify({
      type: 'playListPart_v2',
      data: {
        ...listInfo,
        list: await getListMusics(listInfo.id),
      },
    })
  )
  try {
    await handleSaveFile(`${path}/lx_list_part_${filterFileName(listInfo.name)}.lxmc`, data)
  } catch (error: any) {
    log.error(
      `LIBRARY list_export_failed name="${listInfo.name}" path=${path} stage=save_file reason=${error?.message ?? 'unknown'}`
    )
  }
}
export const handleExport = (listInfo: LX.List.MyListInfo, path: string) => {
  toast(global.i18n.t('setting_backup_part_export_list_tip_zip'))
  exportList(listInfo, path)
    .then(() => {
      toast(global.i18n.t('setting_backup_part_export_list_tip_success'))
    })
    .catch((err: any) => {
      log.error(
        `LIBRARY list_export_failed name="${listInfo.name}" stage=export reason=${err?.message ?? 'unknown'}`
      )
      toast(
        global.i18n.t('setting_backup_part_export_list_tip_failed') + ': ' + (err.message as string)
      )
    })
}

export const handleSync = (listInfo: LX.List.UserListInfo) => {
  void confirmDialog({
    message: global.i18n.t('list_sync_confirm_tip', { name: listInfo.name }),
    confirmButtonText: global.i18n.t('list_remove_tip_button'),
  }).then((isSync) => {
    if (!isSync) return
    void syncSourceList(listInfo)
      .then(() => {
        toast(global.i18n.t('list_update_success', { name: listInfo.name }))
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        log.error(
          `LIBRARY list_update_failed listId=${listInfo.id} source=${listInfo.source} stage=sync reason=${message}`
        )
        toast(`${global.i18n.t('list_update_error', { name: listInfo.name })}: ${message}`)
      })
  })
}

export const buildLocalMusicInfoByFilePath = (file: FileType): LX.Music.MusicInfoLocal => {
  const index = file.name.lastIndexOf('.')
  return {
    id: file.path,
    name: file.name.substring(0, index),
    singer: '',
    source: 'local',
    interval: null,
    meta: {
      albumName: '',
      filePath: file.path,
      songId: file.path,
      picUrl: '',
      ext: file.name.substring(index + 1),
    },
  }
}
export const buildLocalMusicInfo = (
  filePath: string,
  metadata: MusicMetadataFull,
  picUrl?: string | null
): LX.Music.MusicInfoLocal => {
  return {
    id: filePath,
    name: metadata.name,
    singer: metadata.singer,
    source: 'local',
    interval: formatPlayTime2(metadata.interval),
    meta: {
      albumName: metadata.albumName,
      filePath,
      songId: filePath,
      picUrl: picUrl ?? '',
      ext: metadata.ext,
    },
  }
}
const createLocalMusicInfos = async (
  filePaths: string[],
  errorPath: string[]
): Promise<LX.Music.MusicInfoLocal[]> => {
  const list: LX.Music.MusicInfoLocal[] = []
  filePaths = [...filePaths]
  while (filePaths.length) {
    const tasks = [
      filePaths.shift(),
      filePaths.shift(),
      filePaths.shift(),
      filePaths.shift(),
      filePaths.shift(),
    ].filter(Boolean) as string[]

    await Promise.all(
      tasks.map(async (path) => {
        try {
          const info = await readMetadata(path)
          const picPath = await readPic(path).catch(() => null)
          return { path, info, picPath, error: null }
        } catch (err) {
          console.error(
            `LOCAL_IMPORT event=read_metadata_failed path=${path} error=`,
            err instanceof Error ? err.message : err
          )
          return {
            path,
            info: null,
            picPath: null,
            error: err.message || global.i18n.t('unknown_error'),
          }
        }
      })
    ).then((res) => {
      for (const { path, info, picPath, error } of res) {
        if (!info) {
          console.log(
            `[本地导入] 读取失败: ${path.split('/').at(-1)} - ${error || 'readMetadata返回null'}`
          )
          errorPath.push(path)
          continue
        }
        const musicInfo = buildLocalMusicInfo(path, info, picPath)
        list.push(musicInfo)
      }
    })
  }
  return list
}

const createThrottleAddMusics = (
  add: (listId: string, musicInfos: LX.Music.MusicInfoLocal[]) => Promise<void>,
  remove: (listId: string, errorPath: string[]) => Promise<void>,
  listId: string
) => {
  let timer: number | null = null
  let _musicInfos: LX.Music.MusicInfoLocal[] = []
  let _errorPath: string[] = []
  return (musicInfos: LX.Music.MusicInfoLocal[], errorPath?: string[]) => {
    if (musicInfos.length) _musicInfos = [..._musicInfos, ...musicInfos]
    if (errorPath) _errorPath = [..._errorPath, ...errorPath]
    if (timer) return
    timer = BackgroundTimer.setTimeout(async () => {
      timer = null
      let musicInfos = _musicInfos
      _musicInfos = []
      let errorPath = _errorPath
      _errorPath = []
      if (musicInfos.length) await add(listId, musicInfos)
      if (errorPath.length) await remove(listId, errorPath)
    }, 1000)
  }
}

const handleUpdateMusics = async (
  filePaths: string[],
  throttleUpdateMusics: (musicInfos: LX.Music.MusicInfoLocal[], errorPath?: string[]) => void,
  index: number = -1,
  total: number = 0,
  errorPath: string[] = []
) => {
  console.log(`LOCAL_IMPORT event=read_metadata_started files=${filePaths.length}`)
  if (!total) total = filePaths.length
  const paths = filePaths.slice(index + 1, index + 11)
  console.log(`LOCAL_IMPORT event=batch_started files=${paths.length}`)

  const musicInfos = await createLocalMusicInfos(paths, errorPath)
  console.log(
    `[本地导入] 本批次成功: ${musicInfos.length} 个，失败: ${paths.length - musicInfos.length} 个`
  )

  if (musicInfos.length) throttleUpdateMusics(musicInfos)
  index += 10
  if (filePaths.length - 1 > index)
    await handleUpdateMusics(filePaths, throttleUpdateMusics, index, total, errorPath)
  else {
    if (errorPath.length) {
      console.log(`LOCAL_IMPORT event=read_metadata_failed_count count=${errorPath.length}`)
      console.log(`LOCAL_IMPORT event=failed_files`)
      errorPath.forEach((p, i) => {
        console.log(`LOCAL_IMPORT event=failed_file index=${i + 1} name=${p.split('/').at(-1)}`)
      })
      log.warn(
        `LIBRARY metadata_parse_failed count=${errorPath.length} reason=parse_failed action=skip`
      )
      toast(
        global.i18n.t('list_select_local_file_result_failed_tip', {
          total,
          success: total - errorPath.length,
          failed: errorPath.length,
        }),
        'long'
      )
    } else {
      toast(global.i18n.t('list_select_local_file_result_tip', { total }), 'long')
    }
    throttleUpdateMusics([], errorPath)
  }
}
export const handleImportMediaFile = async (listInfo: LX.List.MyListInfo, path: string) => {
  console.log(`LOCAL_IMPORT event=start`)
  console.log(`LOCAL_IMPORT event=context list=${listInfo.name}`)
  console.log(`LOCAL_IMPORT event=context path=${path}`)

  setFetchingListStatus(listInfo.id, true)
  let importSuccess = false
  let importError = ''
  let importedCount = 0

  try {
    console.log(`LOCAL_IMPORT event=scanning_audio_files`)
    const files = await scanAudioFiles(path)
    console.log(`LOCAL_IMPORT event=audio_files_found count=${files.length}`)

    if (files.length) {
      console.log(`LOCAL_IMPORT event=audio_file_list`)
      files.forEach((f, i) => {
        console.log(
          `LOCAL_IMPORT event=audio_file index=${i + 1} name=${f.name} mime=${f.mimeType || 'unknown'}`
        )
      })

      const throttleUpdateMusics = createThrottleAddMusics(
        async (listId, musicInfos) => {
          return updateListMusics(musicInfos.map((info) => ({ id: listId, musicInfo: info })))
        },
        async (listId, errorPath) => {
          return removeListMusics(listId, errorPath)
        },
        listInfo.id
      )
      await addListMusics(
        listInfo.id,
        files.map(buildLocalMusicInfoByFilePath),
        settingState.setting['list.addMusicLocationType']
      )
      importedCount = files.length
      console.log(`LOCAL_IMPORT event=added_to_list count=${files.length}`)
      toast(global.i18n.t('list_select_local_file_temp_add_tip', { total: files.length }), 'long')
      await handleUpdateMusics(
        files.map((f) => f.path),
        throttleUpdateMusics
      )
      importSuccess = true
    } else {
      console.log(`LOCAL_IMPORT event=no_audio_files`)
      toast(global.i18n.t('list_select_local_file_empty_tip'), 'long')
      importError = global.i18n.t('audio_file_not_found')
    }
  } catch (error) {
    console.error(
      `LOCAL_IMPORT event=import_failed error=`,
      error instanceof Error ? error.message : error
    )
    importError = error.message || global.i18n.t('unknown_error')
    toast(global.i18n.t('import_failed_detail', { message: error.message }), 'long')
  } finally {
    setFetchingListStatus(listInfo.id, false)
    console.log(`LOCAL_IMPORT event=finished`)
    if (importSuccess) {
      console.log(`LOCAL_IMPORT event=result imported=${importedCount}`)
    } else {
      console.log(`LOCAL_IMPORT event=result status=failed`)
      console.log(`LOCAL_IMPORT event=result reason=${importError}`)
    }
  }
}
