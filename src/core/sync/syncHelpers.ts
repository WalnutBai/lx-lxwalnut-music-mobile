import { getListMusics, overwriteListFull } from '@/core/list'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import { LIST_IDS, storageDataPrefix } from '@/config/constant'
import { getPlayHistory, savePlayHistory, isPlayStatsStorageKey } from '@/utils/data'
import { getPlayStatsRange, replacePlayStats } from '@/core/player/playStatsStore'
import {
  normalizeDownloadTasksForSync,
  normalizeRemoteSyncedDownloadTasks,
  saveDownloadTasks,
} from '@/utils/data/download'
import downloadState from '@/store/download/state'
import { getOneDriveAuth, saveOneDriveAuth } from '@/core/oneDrive/auth'
import { updateSetting } from '@/core/common'
import { overwriteUserApis, getUserApiBackupSnapshot } from '@/core/userApi'
import { getData, importDataSnapshot, saveData } from '@/plugins/storage'
import {
  existsFile,
  mkdir,
  privateStorageDirectoryPath,
  readDir,
  readFileAsBase64,
  writeFile,
} from '@/utils/fs'
import musicRecognition from '@/utils/nativeModules/musicRecognition'
import { restoreCompatiblePlayStats } from './playHistoryCompat'
import { restoreListBackupSafely } from './listBackupCompat'

const BACKUP_COOKIE_KEYS: Array<keyof LX.AppSetting> = [
  'common.wy_cookie',
  'common.wy_serpapi_key',
  'common.tx_cookie',
  'common.tx_cookie_source',
  'common.kg_cookie',
  'common.xiaomi_cookie',
  'common.xiaomi_service_token',
]
const BACKUP_WEBDAV_KEYS: Array<keyof LX.AppSetting> = [
  'sync.webdav.url',
  'sync.webdav.username',
  'sync.webdav.password',
  'sync.webdav.path',
  'sync.webdav.uploadPath',
]
const SENSITIVE_SETTING_KEYS: Array<keyof LX.AppSetting> = [
  'common.wy_cookie',
  'common.wy_serpapi_key',
  'sync.webdav.password',
]

const DEVICE_LOCAL_SETTING_KEYS: Array<keyof LX.AppSetting> = ['my_page.localUserAvatar', 'sync.webdav.cookieIntents']

export const filterSensitiveSettingsForSync = (settings: Partial<LX.AppSetting>) => {
  const nextSettings = { ...settings }
  for (const key of [...SENSITIVE_SETTING_KEYS, ...DEVICE_LOCAL_SETTING_KEYS]) {
    delete nextSettings[key]
  }
  return nextSettings
}

const filterBackupSettings = (settings: Partial<LX.AppSetting>) => {
  const nextSettings = { ...settings }
  for (const key of [...BACKUP_COOKIE_KEYS, ...BACKUP_WEBDAV_KEYS, ...DEVICE_LOCAL_SETTING_KEYS]) {
    delete nextSettings[key]
  }
  return nextSettings
}

const DEVICE_SOURCE_KEYS = new Set(['common.apiSource', 'common.apiSourceMode', 'common.apiSourceBySource'])

export const filterWebDAVSystemSettings = (settings: Partial<LX.AppSetting>) =>
  Object.fromEntries(Object.entries(filterBackupSettings(settings)).filter(([key]) =>
    !key.startsWith('sync.') && !DEVICE_SOURCE_KEYS.has(key) &&
    !key.startsWith('common.xiaomi_') && Object.prototype.hasOwnProperty.call(settingState.setting, key),
  )) as Partial<LX.AppSetting>

const getBackupCookies = (settings: Partial<LX.AppSetting>): Partial<LX.AppSetting> => {
  const cookies: Partial<LX.AppSetting> = {}
  for (const key of BACKUP_COOKIE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(settings, key)) {
      Object.assign(cookies, { [key]: settings[key] })
    }
  }
  return cookies
}

const getBackupWebdav = (
  settings: Partial<LX.AppSetting>
): NonNullable<LX.ConfigFile.BackupWebAccounts['webdav']> => {
  const webdav: NonNullable<LX.ConfigFile.BackupWebAccounts['webdav']> = {}
  if (Object.prototype.hasOwnProperty.call(settings, 'sync.webdav.url')) {
    webdav.url = settings['sync.webdav.url']
  }
  if (Object.prototype.hasOwnProperty.call(settings, 'sync.webdav.username')) {
    webdav.username = settings['sync.webdav.username']
  }
  if (Object.prototype.hasOwnProperty.call(settings, 'sync.webdav.password')) {
    webdav.password = settings['sync.webdav.password']
  }
  if (Object.prototype.hasOwnProperty.call(settings, 'sync.webdav.path')) {
    webdav.path = settings['sync.webdav.path']
  }
  if (Object.prototype.hasOwnProperty.call(settings, 'sync.webdav.uploadPath')) {
    webdav.uploadPath = settings['sync.webdav.uploadPath']
  }
  return webdav
}

const DATA_SELECTION_KEYS = [
  '@setting_v1',
  '@user_list',
  '@play_history',
  '@play_stats',
  '@download_list',
  '@onedrive_auth',
  '@onedrive_pending_auth',
  '@onedrive_config',
  '@webdav_music_config',
] as const

const shouldExcludeStorageKey = (key: string) =>
  DATA_SELECTION_KEYS.includes(key as (typeof DATA_SELECTION_KEYS)[number]) ||
  isPlayStatsStorageKey(key) ||
  key.startsWith('@webdav_sync_v2_') ||
  key.startsWith('@list__') ||
  key.startsWith('@user_api__') ||
  key === '@theme' ||
  key.startsWith(storageDataPrefix.boardCovers) ||
  key.startsWith(storageDataPrefix.plazaState) ||
  key === storageDataPrefix.hotSearchPool

const collectPrivateFiles = async (dirNames: string[]) => {
  const files: LX.ConfigFile.BackupPrivateFile[] = []
  const pending = dirNames.map((path) => ({
    path,
    absolute: `${privateStorageDirectoryPath}/${path}`,
  }))
  while (pending.length) {
    const current = pending.pop()!
    if (!(await existsFile(current.absolute))) continue
    for (const entry of await readDir(current.absolute)) {
      const relativePath = `${current.path}/${entry.name}`
      if (entry.isDirectory) {
        pending.push({ path: relativePath, absolute: entry.path })
      } else if (entry.isFile) {
        files.push({ path: relativePath, data: await readFileAsBase64(entry.path) })
      }
    }
  }
  return files
}

const restorePrivateFiles = async (files: LX.ConfigFile.BackupPrivateFile[]) => {
  for (const file of files) {
    const segments = file.path.replace(/\\/g, '/').split('/')
    if (
      !['theme_images', 'backgrounds', 'fonts'].includes(segments[0]) ||
      segments.length < 2 ||
      segments.some((segment) => !segment || segment === '.' || segment === '..')
    ) {
      continue
    }
    const targetPath = `${privateStorageDirectoryPath}/${segments.join('/')}`
    await mkdir(targetPath.slice(0, targetPath.lastIndexOf('/')))
    await writeFile(targetPath, file.data, 'base64')
  }
}

const getCurrentListData = async (): Promise<LX.List.ListDataFull> => {
  const defaultList = await getListMusics(listState.defaultList.id)
  const loveList = await getListMusics(listState.loveList.id)
  const tempList = await getListMusics(LIST_IDS.TEMP)
  const userList = []
  for await (const list of listState.userList) {
    userList.push({ ...list, list: await getListMusics(list.id) })
  }
  return { defaultList, loveList, userList, tempList }
}

const restoreListsSafely = (value: unknown) =>
  restoreListBackupSafely(value, getCurrentListData, overwriteListFull)

export const getAllDataForSync = async (selection?: LX.ConfigFile.BackupSelection, webdav = false) => {
  const actualSelection = selection ?? {
    lists: true,
    playStats: true,
    downloadTasks: true,
    settings: true,
    themes: true,
    images: true,
    cookies: false,
    webAccounts: false,
  }
  const data: LX.ConfigFile.AllDataV3['data'] = { selection: actualSelection }
  if (actualSelection.lists) data.lists = await getCurrentListData()
  if (actualSelection.playStats) {
    data.playHistory = await getPlayHistory()
    data.playStats = await getPlayStatsRange()
  }
  if (actualSelection.downloadTasks) {
    data.downloadTasks = normalizeDownloadTasksForSync(downloadState.tasks)
  }
  if (actualSelection.settings) {
    data.settings = webdav ? filterWebDAVSystemSettings(settingState.setting) : selection
      ? filterBackupSettings(settingState.setting)
      : filterSensitiveSettingsForSync(settingState.setting)
    if (!webdav) {
      data.userApis = await getUserApiBackupSnapshot()
      data.recognitionSource = await musicRecognition.getRecognitionSource()
    }
  }
  const privateDirs: string[] = []
  if (actualSelection.themes) privateDirs.push('fonts')
  if (actualSelection.images) privateDirs.push('theme_images', 'backgrounds')
  if (privateDirs.length) {
    data.privateStorageRoot = privateStorageDirectoryPath
    data.privateFiles = await collectPrivateFiles(privateDirs)
  }
  if (actualSelection.themes) {
    data.themesData = (await getData('@theme')) as LX.Theme[] | undefined
  }
  if (actualSelection.cookies) data.cookies = getBackupCookies(settingState.setting)
  if (actualSelection.webAccounts) {
    data.webAccounts = { webdav: getBackupWebdav(settingState.setting) }
    const oneDriveAuth = await getOneDriveAuth()
    if (oneDriveAuth) data.webAccounts.oneDrive = oneDriveAuth
    const oneDrivePending = await getData<LX.OneDrive.PendingAuth>('@onedrive_pending_auth')
    if (oneDrivePending) data.webAccounts.oneDrivePending = oneDrivePending
    const oneDriveConfig = await getData<LX.OneDrive.Config>('@onedrive_config')
    if (oneDriveConfig) data.webAccounts.oneDriveConfig = oneDriveConfig
    const webdavMusicConfig = await getData<LX.WebDAV.Config>('@webdav_music_config')
    if (webdavMusicConfig) data.webAccounts.webdavMusicConfig = webdavMusicConfig
  }
  return data
}

export const restoreBackupData = async (
  data: LX.ConfigFile.AllDataV3['data'],
  selection: LX.ConfigFile.BackupSelection,
  applyWebDAVSettings?: (settings: Partial<LX.AppSetting>) => void,
) => {
  const compatibleStats = selection.playStats ? restoreCompatiblePlayStats(data.playStats, data.playHistory) : []
  if (selection.lists) {
    if (!data.lists) throw new Error('备份中缺少歌单数据，已拒绝覆盖本地歌单')
    await restoreListsSafely(data.lists)
  }

  if (selection.playStats) {
    if (
      compatibleStats.length ||
      Array.isArray(data.playStats) ||
      Array.isArray(data.playHistory)
    ) {
      await replacePlayStats(compatibleStats)
    }
    if (Array.isArray(data.playHistory)) {
      await savePlayHistory(data.playHistory)
      global.app_event.playHistoryUpdated()
    }
  }

  if (selection.downloadTasks && Array.isArray(data.downloadTasks)) {
    const tasks = normalizeRemoteSyncedDownloadTasks(data.downloadTasks)
    downloadState.tasks = tasks
    await saveDownloadTasks(tasks)
    global.app_event.download_list_changed()
  }

  const selectedPrivateFiles = data.privateFiles?.filter(
    (file) =>
      (selection.themes && file.path.startsWith('fonts/')) ||
      (selection.images &&
        (file.path.startsWith('theme_images/') || file.path.startsWith('backgrounds/')))
  )
  if (selectedPrivateFiles?.length) await restorePrivateFiles(selectedPrivateFiles)

  if (selection.settings) {
    if (data.appStorage && !applyWebDAVSettings) {
      let snapshot = data.appStorage
      if (data.privateStorageRoot && data.privateStorageRoot !== privateStorageDirectoryPath) {
        snapshot = JSON.parse(
          JSON.stringify(snapshot).split(data.privateStorageRoot).join(privateStorageDirectoryPath)
        )
      }
      await importDataSnapshot(snapshot, shouldExcludeStorageKey)
    }
    if (data.settings) {
      const settings = applyWebDAVSettings ? filterWebDAVSystemSettings(data.settings) : filterBackupSettings(data.settings)
      if (data.privateStorageRoot && data.privateStorageRoot !== privateStorageDirectoryPath) {
        for (const key of ['theme.customBgPicPath'] as const) {
          const value = settings[key]
          if (typeof value === 'string') {
            settings[key] = value.split(data.privateStorageRoot).join(privateStorageDirectoryPath)
          }
        }
      }
      if (applyWebDAVSettings) applyWebDAVSettings(settings)
      else updateSetting(settings)
    }
    if (data.userApis && !applyWebDAVSettings) await overwriteUserApis(data.userApis)
    if (data.recognitionSource && !applyWebDAVSettings) {
      await musicRecognition.setRecognitionSource(data.recognitionSource)
    }
  }

  if (selection.cookies) {
    const cookies = data.cookies ?? getBackupCookies(data.settings ?? {})
    if (Object.keys(cookies).length) updateSetting(cookies)
  }

  if (selection.webAccounts) {
    const webdav = data.webAccounts?.webdav ?? getBackupWebdav(data.settings ?? {})
    const webdavSettings: Partial<LX.AppSetting> = {}
    if (webdav.url != null) webdavSettings['sync.webdav.url'] = webdav.url
    if (webdav.username != null) webdavSettings['sync.webdav.username'] = webdav.username
    if (webdav.password != null) webdavSettings['sync.webdav.password'] = webdav.password
    if (webdav.path != null) webdavSettings['sync.webdav.path'] = webdav.path
    if (webdav.uploadPath != null) webdavSettings['sync.webdav.uploadPath'] = webdav.uploadPath
    if (Object.keys(webdavSettings).length) updateSetting(webdavSettings)
    if (data.webAccounts?.oneDrive) await saveOneDriveAuth(data.webAccounts.oneDrive)
    if (data.webAccounts?.oneDrivePending) {
      await saveData('@onedrive_pending_auth', data.webAccounts.oneDrivePending)
    }
    if (data.webAccounts?.oneDriveConfig) {
      await saveData('@onedrive_config', data.webAccounts.oneDriveConfig)
    }
    if (data.webAccounts?.webdavMusicConfig) {
      await saveData('@webdav_music_config', data.webAccounts.webdavMusicConfig)
    }
  }

  if (selection.themes && data.themesData) {
    await saveData('@theme', data.themesData)
  }
}
