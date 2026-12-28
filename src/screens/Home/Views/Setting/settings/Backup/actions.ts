import { LIST_IDS } from '@/config/constant'
import {
  createList,
  getListMusics,
  overwriteList,
  overwriteListFull,
  overwriteListMusics,
} from '@/core/list'
import { getAllDataForSync, restoreBackupData } from '@/core/sync/syncHelpers'
import { filterMusicList, fixNewMusicInfoQuality, toNewMusicInfo } from '@/utils'
import { log } from '@/utils/log'
import { confirmDialog, handleReadFile, handleSaveFile, showImportTip, toast } from '@/utils/tools'
import listState from '@/store/list/state'
import { readFileAsBase64, stat, writeFile } from '@/utils/fs'
import {
  LOCAL_BACKUP_FILES,
  createImagesBackup,
  createOtherBackupData,
  createThemesBackup,
  mergeLocalBackupData,
  parseLocalZipBackup,
} from '@/core/sync/localBackupFormat'

type ImportConfigData = {
  type: string
  data?: unknown
  defaultList?: unknown
  playList?: unknown
}

const getAllLists = async () => {
  const lists = []
  lists.push(
    await getListMusics(listState.defaultList.id).then((musics) => ({
      ...listState.defaultList,
      list: musics,
    }))
  )
  lists.push(
    await getListMusics(listState.loveList.id).then((musics) => ({
      ...listState.loveList,
      list: musics,
    }))
  )

  for await (const list of listState.userList) {
    lists.push(await getListMusics(list.id).then((musics) => ({ ...list, list: musics })))
  }

  return lists
}
const importOldListData = async (lists: any[]) => {
  const allLists = await getAllLists()
  for (const list of lists) {
    try {
      const targetList = allLists.find((l) => l.id == list.id)
      if (targetList) {
        targetList.list = filterMusicList((list.list as any[]).map((m) => toNewMusicInfo(m)))
      } else {
        const listInfo = {
          name: list.name,
          id: list.id,
          list: filterMusicList((list.list as any[]).map((m) => toNewMusicInfo(m))),
          source: list.source,
          sourceListId: list.sourceListId,
          locationUpdateTime: list.locationUpdateTime ?? null,
          origin: list.origin,
        }
        allLists.push(listInfo as LX.List.UserListInfoFull)
      }
    } catch (err) {
      console.log(err instanceof Error ? err.message : err)
    }
  }
  const defaultList = allLists.shift()!.list
  const loveList = allLists.shift()!.list
  await overwriteListFull({
    defaultList,
    loveList,
    userList: allLists as LX.List.UserListInfoFull[],
  })
}
const importNewListData = async (
  lists: Array<
    LX.List.MyDefaultListInfoFull | LX.List.MyLoveListInfoFull | LX.List.UserListInfoFull
  >
) => {
  const allLists = await getAllLists()
  for (const list of lists) {
    try {
      const targetList = allLists.find((l) => l.id == list.id)
      if (targetList) {
        targetList.list = filterMusicList(list.list).map((m) => fixNewMusicInfoQuality(m))
      } else {
        const data = {
          name: list.name,
          id: list.id,
          list: filterMusicList(list.list).map((m) => fixNewMusicInfoQuality(m)),
          source: (list as LX.List.UserListInfoFull).source,
          sourceListId: (list as LX.List.UserListInfoFull).sourceListId,
          locationUpdateTime: (list as LX.List.UserListInfoFull).locationUpdateTime ?? null,
          origin: (list as LX.List.UserListInfoFull).origin,
        }
        allLists.push(data as LX.List.UserListInfoFull)
      }
    } catch (err) {
      console.log(err instanceof Error ? err.message : err)
    }
  }
  const defaultList = allLists.shift()!.list
  const loveList = allLists.shift()!.list
  await overwriteListFull({
    defaultList,
    loveList,
    userList: allLists as LX.List.UserListInfoFull[],
  })
}

/**
 * Import a single list
 * @param listData
 * @param position
 * @returns
 */
export const handleImportListPart = async (
  listData: LX.ConfigFile.MyListInfoPart['data'],
  position: number = listState.userList.length
) => {
  const targetList = listState.allList.find((l) => l.id === listData.id)
  console.log(
    `[LIST_IMPORT] event=apply_start listId=${listData.id} name=${listData.name} count=${listData.list.length} position=${position} targetExists=${!!targetList}`
  )
  if (targetList) {
    const confirm = await confirmDialog({
      message: global.i18n.t('list_import_part_confirm', {
        importName: listData.name,
        localName: targetList.name,
      }),
      cancelButtonText: global.i18n.t('list_import_part_button_cancel'),
      confirmButtonText: global.i18n.t('list_import_part_button_confirm'),
      bgClose: false,
    })
    console.log(`[LIST_IMPORT] event=overwrite_confirm result=${confirm}`)
    if (confirm) {
      listData.name = targetList.name
      void overwriteList(listData)
        .then(() => {
          toast(global.i18n.t('setting_backup_part_import_list_tip_success'))
        })
        .catch((err) => {
          console.error(
            `[LIST_IMPORT] event=overwrite_failed listId=${listData.id}`,
            err?.stack ?? err
          )
          log.error(`SYNC import_list_failed stage=overwrite_list reason=${err?.message}`)
          toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
        })
      return
    }
    listData.id += `__${Date.now()}`
  }
  const userList = listData as LX.List.UserListInfoFull
  void createList({
    name: userList.name,
    id: userList.id,
    list: userList.list,
    source: userList.source,
    sourceListId: userList.sourceListId,
    origin:
      userList.id.startsWith('rec_') ||
      (userList.id.includes('_album_') && !!userList.source && !!userList.sourceListId)
        ? 'collected'
        : userList.origin === 'created' ||
            (!userList.origin && !userList.source && !userList.sourceListId)
          ? 'created'
          : 'collected',
    position: Math.max(position, -1),
  })
    .then(() => {
      toast(global.i18n.t('setting_backup_part_import_list_tip_success'))
    })
    .catch((err) => {
      log.error(`SYNC import_list_failed stage=create_list reason=${err?.message}`)
      toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
    })
}

const showConfirm = async () => {
  return confirmDialog({
    message: global.i18n.t('list_import_part_confirm_tip'),
    cancelButtonText: global.i18n.t('dialog_cancel'),
    confirmButtonText: global.i18n.t('confirm_button_text'),
    bgClose: false,
  })
}

const importBackupData = async (
  data: LX.ConfigFile.AllDataV3['data'],
  requestedSelection: LX.ConfigFile.BackupSelection
) => {
  if (!(await showConfirm())) return true
  const storedSelection = data.selection
  const selection: LX.ConfigFile.BackupSelection = {
    lists: requestedSelection.lists && (storedSelection?.lists ?? !!data.lists),
    playStats:
      requestedSelection.playStats &&
      (storedSelection?.playStats ?? (!!data.playStats || !!data.playHistory)),
    downloadTasks: false,
    settings:
      requestedSelection.settings &&
      (storedSelection?.settings ?? (!!data.settings || !!data.appStorage)),
    userApis:
      requestedSelection.userApis &&
      (storedSelection?.userApis ?? !!data.userApis),
    themes: requestedSelection.themes && (storedSelection?.themes ?? !!data.themesData),
    images:
      requestedSelection.images &&
      (storedSelection?.images ??
        !!data.privateFiles?.some((file) => !file.path.startsWith('fonts/'))),
    cookies: requestedSelection.cookies && (storedSelection?.cookies ?? !!data.cookies),
    webAccounts:
      requestedSelection.webAccounts && (storedSelection?.webAccounts ?? !!data.webAccounts),
  }
  await restoreBackupData(data, selection)
  toast('部分设置需要重启后生效')
}

const importLocalZip = async (
  path: string,
  selection: LX.ConfigFile.BackupSelection
): Promise<boolean | undefined> => {
  const part = parseLocalZipBackup(await readFileAsBase64(path))
  return importBackupData(part.data, selection)
}

const importLocalBackupFiles = async (
  paths: string[],
  selection: LX.ConfigFile.BackupSelection
): Promise<boolean | undefined> => {
  let data: LX.ConfigFile.AllDataV3['data'] = {}
  for (const path of paths) {
    let next: LX.ConfigFile.AllDataV3['data']
    if (path.toLowerCase().endsWith('.zip')) {
      next = parseLocalZipBackup(await readFileAsBase64(path)).data
    } else {
      const backup = await handleReadFile<ImportConfigData>(path)
      if (backup.type !== 'allData_v3' || !backup.data) {
        throw new Error('多文件导入仅支持当前三文件备份格式')
      }
      next = backup.data
    }
    data = mergeLocalBackupData(data, next)
  }
  return importBackupData(data, selection)
}

const importPlayList = async (path: string, selection: LX.ConfigFile.BackupSelection) => {
  if (path.toLowerCase().endsWith('.zip')) return importLocalZip(path, selection)
  let configData: ImportConfigData
  try {
    configData = await handleReadFile<ImportConfigData>(path)
    console.log(`[LIST_IMPORT] stage=open_with_read_done type=${configData?.type}`)
  } catch (error: unknown) {
    log.error(
      `SYNC import_list_failed stage=read_file reason=${error instanceof Error ? error.message : String(error)}`
    )
    throw error
  }

  switch (configData.type) {
    case 'defautlList':
      if (!selection.lists || !(await showConfirm())) return true
      await overwriteListMusics(
        LIST_IDS.DEFAULT,
        filterMusicList(
          (configData.data as LX.List.MyDefaultListInfoFull).list.map((m) => toNewMusicInfo(m))
        )
      )
      break
    case 'playList':
      if (!selection.lists || !(await showConfirm())) return true
      await importOldListData(configData.data as unknown[])
      break
    case 'playList_v2':
      if (!selection.lists || !(await showConfirm())) return true
      await importNewListData(
        configData.data as Array<
          LX.List.MyDefaultListInfoFull | LX.List.MyLoveListInfoFull | LX.List.UserListInfoFull
        >
      )
      break
    case 'allData':
      if (!selection.lists || !(await showConfirm())) return true
      if (configData.defaultList)
        await overwriteListMusics(
          LIST_IDS.DEFAULT,
          filterMusicList(
            (configData.defaultList as LX.List.MyDefaultListInfoFull).list.map((music) =>
              toNewMusicInfo(music)
            )
          )
        )
      else await importOldListData(configData.playList as unknown[])
      break
    case 'allData_v2':
      if (!selection.lists || !(await showConfirm())) return true
      await importNewListData(
        configData.playList as Array<
          LX.List.MyDefaultListInfoFull | LX.List.MyLoveListInfoFull | LX.List.UserListInfoFull
        >
      )
      break
    case 'allData_v3':
      return importBackupData(configData.data as LX.ConfigFile.AllDataV3['data'], selection)
    case 'playListPart':
      if (!selection.lists) return true
      {
        const listData = configData.data as LX.ConfigFile.MyListInfoPart['data']
        listData.list = filterMusicList(listData.list.map((music) => toNewMusicInfo(music)))
        void handleImportListPart(listData)
      }
      return true
    case 'playListPart_v2':
      if (!selection.lists) return true
      {
        const listData = configData.data as LX.ConfigFile.MyListInfoPart['data']
        listData.list = filterMusicList(listData.list).map((music) => fixNewMusicInfoQuality(music))
        void handleImportListPart(listData)
      }
      return true
    default:
      showImportTip(configData.type)
  }
}

export const handleImportList = (
  path: string | string[],
  selection: LX.ConfigFile.BackupSelection
) => {
  const paths = Array.isArray(path) ? path : [path]
  if (!paths.length) return
  toast(global.i18n.t('setting_backup_part_import_list_tip_unzip'))
  const task =
    paths.length > 1
      ? importLocalBackupFiles(paths, selection)
      : importPlayList(paths[0], selection)
  void task
    .then((skipTip) => {
      if (skipTip) return
      toast(global.i18n.t('setting_backup_part_import_list_tip_success'))
    })
    .catch((error: unknown) => {
      console.error(
        '[LIST_IMPORT] event=open_with_import_failed',
        error instanceof Error ? error.stack : error
      )
      log.error(
        `SYNC import_list_failed reason=${error instanceof Error ? error.message : String(error)}`
      )
      toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
    })
}

const exportAllList = async (path: string, selection: LX.ConfigFile.BackupSelection) => {
  const data = await getAllDataForSync(selection)
  const timestamp = Date.now()
  const tasks: Array<Promise<unknown>> = []
  if (selection.themes) {
    tasks.push(
      writeFile(
        `${path}/${LOCAL_BACKUP_FILES.themes}`,
        createThemesBackup(data, timestamp),
        'base64'
      )
    )
  }
  if (selection.images) {
    tasks.push(
      writeFile(
        `${path}/${LOCAL_BACKUP_FILES.images}`,
        createImagesBackup(data, timestamp),
        'base64'
      )
    )
  }
  const otherSelection = { ...selection, themes: false, images: false }
  if (Object.values(otherSelection).some(Boolean)) {
    tasks.push(
      handleSaveFile(`${path}/${LOCAL_BACKUP_FILES.other}`, createOtherBackupData(data, selection))
    )
  }
  await Promise.all(tasks)

  const names: string[] = []
  if (selection.themes) names.push(LOCAL_BACKUP_FILES.themes)
  if (selection.images) names.push(LOCAL_BACKUP_FILES.images)
  if (Object.values(otherSelection).some(Boolean)) names.push(LOCAL_BACKUP_FILES.other)

  let size = 0
  for (const name of names) {
    const info = await stat(`${path}/${name}`).catch(() => null)
    if (info) size += info.size
  }
  const folder = path.split('/').filter(Boolean).pop() ?? 'backup'
  return { size, fileName: names.length === 1 ? names[0] : folder }
}
export const handleExportList = (path: string, selection: LX.ConfigFile.BackupSelection) => {
  toast(global.i18n.t('setting_backup_part_export_list_tip_zip'))
  return exportAllList(path, selection)
    .then((info) => {
      toast(global.i18n.t('setting_backup_part_export_list_tip_success'))
      return info
    })
    .catch((err: any) => {
      log.error(`SYNC export_list_failed reason=${err?.message}`)
      toast(
        global.i18n.t('setting_backup_part_export_list_tip_failed') + ': ' + (err.message as string)
      )
      return null
    })
}
