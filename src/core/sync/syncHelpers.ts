import { getListMusics, overwriteListFull } from '@/core/list'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import { LIST_IDS, storageDataPrefix } from '@/config/constant'
import { getPlayHistory, getUserApiList, getUserApiScript, savePlayHistory } from '@/utils/data'
import { getPlayStatsList, loadPlayStats, replacePlayStats } from '@/core/player/playStatsStore'
import {
  normalizeDownloadTasksForSync,
  normalizeRemoteSyncedDownloadTasks,
  saveDownloadTasks,
} from '@/utils/data/download'
import downloadState from '@/store/download/state'
import { getOneDriveAuth, saveOneDriveAuth } from '@/core/oneDrive/auth'
import { updateSetting } from '@/core/common'
import { overwriteUserApis } from '@/core/userApi'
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

export const filterSensitiveSettingsForSync = (settings: Partial<LX.AppSetting>) => {
  const nextSettings = { ...settings }
  for (const key of SENSITIVE_SETTING_KEYS) delete nextSettings[key]
  return nextSettings
}

export const filterBackupSettings = (settings: Partial<LX.AppSetting>) => {
  const nextSettings = { ...settings }
  for (const key of [...BACKUP_COOKIE_KEYS, ...BACKUP_WEBDAV_KEYS]) delete nextSettings[key]
  return nextSettings
}

export const getBackupCookies = (settings: Partial<LX.AppSetting>): Partial<LX.AppSetting> => {
  const cookies: Partial<LX.AppSetting> = {}
  for (const key of BACKUP_COOKIE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(settings, key)) {
      Object.assign(cookies, { [key]: settings[key] })
    }
  }
  return cookies
}

export const getBackupWebdav = (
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

/*
  备份 / 云同步时按 key 排除 —— **导入侧（恢复）生效**。

  先说准它今天到底管什么，别把推导当事实（2026-10-30 自查更正）：
  - **导出侧已经不再收集存储快照**：`getAllDataForSync` 里 `data.appStorage` 那段被删掉了
    （见下面 `:210-216` 的注释：几百次 bridge 往返、且从未写进任何上传文件）。
    所以「缓存会跟着备份上传」这个说法**在当前代码下不成立**。
  - 真正生效的地方是**恢复**：`restoreBackupData`（`:289`）用 `importDataSnapshot(snapshot, shouldExcludeStorageKey)`
    过滤旧版 `backup.json` 里遗留的 `appStorage`。

  那为什么还要加下面三项？**前瞻保险**，不是当下的流量问题：
  2026-10-30 下游 UI 同步新增了「榜单封面表 / 歌单广场状态 / 热搜池」三个渲染缓存键。
  它们都是设备本地缓存（下游对应实现也是 SharedPreferences 本地），一旦将来有人重新开启
  「全量存储快照」收集或做整机搬迁，这三个键就会凭空跨端；恢复别人的缓存只会先显示陈旧封面，
  没有任何收益。用 `storageDataPrefix` 常量而不是字面量，键前缀改了这里自动跟上。

  ⚠️ **不要**把用户数据加进这个列表：`@search_history_list` / `@play_history` / `@play_stats` 这类
  必须跨端（那是用户可见的东西，被排除掉等于丢数据）。
*/
const shouldExcludeStorageKey = (key: string) =>
  DATA_SELECTION_KEYS.includes(key as (typeof DATA_SELECTION_KEYS)[number]) ||
  key.startsWith('@list__') ||
  key.startsWith('@user_api__') ||
  key === '@theme' ||
  // 渲染缓存（设备本地，不跨端）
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

export const getAllDataForSync = async (selection?: LX.ConfigFile.BackupSelection) => {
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
    await loadPlayStats()
    data.playStats = getPlayStatsList().slice()
  }
  if (actualSelection.downloadTasks) {
    data.downloadTasks = normalizeDownloadTasksForSync(downloadState.tasks)
  }
  if (actualSelection.settings) {
    data.settings = selection
      ? filterBackupSettings(settingState.setting)
      : filterSensitiveSettingsForSync(settingState.setting)
    const userApiList = await getUserApiList()
    const userApiScripts: Record<string, string> = {}
    for (const api of userApiList) userApiScripts[api.id] = await getUserApiScript(api.id)
    data.userApis = { list: userApiList, scripts: userApiScripts }
    data.recognitionSource = await musicRecognition.getRecognitionSource()
    /*
      ⚠️ 不再收集 data.appStorage（全量存储快照）：以前这里会逐 key 读一遍 AsyncStorage
      并 JSON.parse（用户有几百个 URL 缓存键时就是几百次 bridge 往返），但收集结果
      从未写进任何上传文件（createWebDAVBackupFiles 不消费它）—— 纯属同步卡顿的死重。
      恢复侧的 data.appStorage 消费保留，兼容旧版云端 legacy backup.json。
    */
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
  selection: LX.ConfigFile.BackupSelection
) => {
  if (selection.lists) {
    if (!data.lists) throw new Error('备份中缺少歌单数据，已拒绝覆盖本地歌单')
    await restoreListsSafely(data.lists)
  }

  if (selection.playStats) {
    if (Array.isArray(data.playHistory)) {
      await savePlayHistory(data.playHistory)
      global.app_event.playHistoryUpdated()
    }
    const compatibleStats = restoreCompatiblePlayStats(data.playStats, data.playHistory)
    if (
      compatibleStats.length ||
      Array.isArray(data.playStats) ||
      Array.isArray(data.playHistory)
    ) {
      await replacePlayStats(compatibleStats)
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
    if (data.appStorage) {
      let snapshot = data.appStorage
      if (data.privateStorageRoot && data.privateStorageRoot !== privateStorageDirectoryPath) {
        snapshot = JSON.parse(
          JSON.stringify(snapshot).split(data.privateStorageRoot).join(privateStorageDirectoryPath)
        )
      }
      await importDataSnapshot(snapshot, shouldExcludeStorageKey)
    }
    if (data.settings) {
      const settings = filterBackupSettings(data.settings)
      if (data.privateStorageRoot && data.privateStorageRoot !== privateStorageDirectoryPath) {
        for (const key of ['theme.customBgPicPath'] as const) {
          const value = settings[key]
          if (typeof value === 'string') {
            settings[key] = value.split(data.privateStorageRoot).join(privateStorageDirectoryPath)
          }
        }
      }
      updateSetting(settings)
    }
    if (data.userApis) await overwriteUserApis(data.userApis)
    if (data.recognitionSource) {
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
