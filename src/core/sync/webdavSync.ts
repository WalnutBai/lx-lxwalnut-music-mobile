import * as webdav from '@/utils/webdav'
import { overwriteListFull } from '@/core/list'
import { filterSensitiveSettingsForSync, getAllDataForSync, restoreBackupData } from './syncHelpers'
import { confirmDialog, toast } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import defaultSetting from '@/config/defaultSetting'
import { webDAVLog } from '@/core/webdavMusic/logger'
import { debounce } from '@/utils/common'
import { getOperationQueue, clearOperationQueue, loadOperationQueue } from './opQueue'
import { applyListOperation } from '@/utils/listManage'
import { overwriteUserApis } from '@/core/userApi'
import { getPlayStatsList, loadPlayStats, replacePlayStats } from '@/core/player/playStatsStore'
import {
  normalizeDownloadTasksForSync,
  normalizeRemoteSyncedDownloadTasks,
  saveDownloadTasks,
} from '@/utils/data/download'
import downloadState from '@/store/download/state'
import {
  WEBDAV_BACKUP_FILES,
  WEBDAV_BACKUP_FILE_ALIASES,
  createWebDAVBackupFiles,
  getSelectedWebDAVBackupFileNames,
  mergeBackupPart,
  parseWebDAVJsonFile,
  parseWebDAVZipFile,
} from './webdavBackupFormat'
import { restoreCompatiblePlayStats } from './playHistoryCompat'
import { validateListBackup } from './listBackupCompat'

interface ListsSyncFile {
  version?: string
  lastModified: number
  data: LX.List.ListDataFull
  playStats?: LX.Player.PlayStatsItem[]
  /** 旧版本字段，仅保留读取兼容，不再写入。 */
  playHistory?: LX.Player.PlayHistoryItem[]
  downloadTasks?: LX.Download.DownloadTask[]
}

interface ListsSyncExtraData {
  playStats: LX.Player.PlayStatsItem[]
  downloadTasks: LX.Download.DownloadTask[]
}

type WebDAVSyncDomain =
  | 'lists'
  | 'playStats'
  | 'downloadTasks'
  | 'settings'
  | 'themes'
  | 'images'
  | 'cookies'
  | 'webAccounts'

let listsChanged = false
let isSyncing = false
let suppressAutoSync = false
let nextListsUploadExtraData: ListsSyncExtraData | null = null
const pendingDomains = new Set<WebDAVSyncDomain>()

let pendingVersion = 0

const isAutomaticSyncEnabled = () =>
  settingState.setting['sync.webdav.autoSync'] &&
  !!settingState.setting['sync.webdav.url'] &&
  Object.values(getWebDAVSelection()).some(Boolean)
const withAutoSyncSuppressed = async <T>(task: () => Promise<T>): Promise<T> => {
  const previous = suppressAutoSync
  suppressAutoSync = true
  try {
    return await task()
  } finally {
    suppressAutoSync = previous
  }
}

const debouncedSync = debounce(() => {
  if (settingState.setting['sync.webdav.autoSyncFrequency'] !== 'realtime') return
  if (!pendingDomains.size || isSyncing || !isAutomaticSyncEnabled()) return
  const requestVersion = pendingVersion
  void uploadSelectedBackup().then((success) => {
    if (!success) return
    if (requestVersion === pendingVersion) {
      pendingDomains.clear()
      listsChanged = false
    } else if (pendingDomains.size) {
      debouncedSync()
    }
  })
}, 3000)

export const markWebDAVSyncChanged = (domain: WebDAVSyncDomain) => {
  if (suppressAutoSync || !isAutomaticSyncEnabled()) return
  if (!getWebDAVSelection()[domain]) return
  if (domain === 'lists') listsChanged = true
  if (settingState.setting['sync.webdav.autoSyncFrequency'] !== 'realtime') return
  pendingDomains.add(domain)
  pendingVersion += 1
  if (isSyncing) return
  debouncedSync()
}

export const markListsChanged = () => markWebDAVSyncChanged('lists')

global.app_event.on('webdavSyncChanged', (domain) => markWebDAVSyncChanged(domain))
global.state_event.on('configUpdated', (keys) => {
  for (const key of keys) {
    const keyName = String(key)
    if (keyName.startsWith('sync.webdav.')) continue
    if (keyName.startsWith('theme.')) {
      markWebDAVSyncChanged('themes')
      continue
    }
    if (
      keyName === 'common.wy_cookie' ||
      keyName === 'common.tx_cookie' ||
      keyName === 'common.kg_cookie' ||
      keyName === 'common.xiaomi_cookie' ||
      keyName === 'common.xiaomi_service_token' ||
      keyName === 'common.wy_serpapi_key'
    ) {
      markWebDAVSyncChanged('cookies')
    } else {
      markWebDAVSyncChanged('settings')
    }
  }
})

function getRemoteListsFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/playlists.json`
}

function getRemoteSettingsFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/settings.json`
}

function getRemoteUserApisFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/user_apis.json`
}

function getRemoteBackupFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/backup.json`
}

function getRemoteBackupPartPath(name: string): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/${name}`
}

const getWebDAVSelection = (): LX.ConfigFile.BackupSelection => ({
  lists: settingState.setting['sync.webdav.syncLists'],
  playStats: settingState.setting['sync.webdav.syncPlayStats'],
  downloadTasks: settingState.setting['sync.webdav.syncDownloadTasks'],
  settings: settingState.setting['sync.webdav.syncSettings'],
  themes: settingState.setting['sync.webdav.syncThemes'],
  images: settingState.setting['sync.webdav.syncImages'],
  cookies: settingState.setting['sync.webdav.syncCookies'],
  webAccounts: settingState.setting['sync.webdav.syncWebAccounts'],
})
const uploadSelectedBackup = async (): Promise<boolean> => {
  if (isSyncing || !isAutomaticSyncEnabled()) return false
  const selection = getWebDAVSelection()
  if (!Object.values(selection).some(Boolean)) return false

  isSyncing = true
  try {
    const timestamp = Date.now()
    const data = await getAllDataForSync(selection)
    for await (const file of createWebDAVBackupFiles(data, selection, timestamp)) {
      const path = getRemoteBackupPartPath(file.name)
      if (file.binary) await webdav.uploadBinaryFile(path, file.content as Uint8Array)
      else await webdav.uploadFile(path, file.content as string)
    }
    suppressAutoSync = true
    try {
      updateSetting({ 'sync.webdav.lastSyncTimeLists': timestamp })
    } finally {
      suppressAutoSync = false
    }
    return true
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    webDAVLog.error(`auto_backup_failed reason=${message}`)
    toast(`自动同步失败: ${message}`, 'long')
    return false
  } finally {
    isSyncing = false
  }
}

export const triggerScheduledWebDAVSync = async () => {
  const frequency = settingState.setting['sync.webdav.autoSyncFrequency']
  if (!settingState.setting['sync.webdav.autoSync'] || !settingState.setting['sync.webdav.url'])
    return false
  if (frequency === 'realtime') return false
  if (!isAutomaticSyncEnabled()) return false

  const now = new Date()
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const thursday = new Date(now)
  thursday.setDate(now.getDate() + (4 - (now.getDay() || 7)))
  const weekYear = thursday.getFullYear()
  const weekOne = new Date(weekYear, 0, 4)
  const weekOneMonday = new Date(weekOne)
  weekOneMonday.setDate(4 - (weekOne.getDay() || 7) + 1)
  const weekNumber = Math.floor((thursday.getTime() - weekOneMonday.getTime()) / 604800000) + 1
  const week = `${weekYear}-W${String(weekNumber).padStart(2, '0')}`
  const shouldRun =
    frequency === 'startup' ||
    (frequency === 'daily' && settingState.setting['sync.webdav.lastAutoSyncDay'] !== day) ||
    (frequency === 'weekly' && settingState.setting['sync.webdav.lastAutoSyncWeek'] !== week)
  if (!shouldRun || isSyncing) return false
  const success = await uploadSelectedBackup()
  if (!success) return false
  suppressAutoSync = true
  try {
    updateSetting({
      ...(frequency === 'daily' ? { 'sync.webdav.lastAutoSyncDay': day } : {}),
      ...(frequency === 'weekly' ? { 'sync.webdav.lastAutoSyncWeek': week } : {}),
    })
  } finally {
    suppressAutoSync = false
  }
  return true
}

interface WebDAVBackupFile extends LX.ConfigFile.AllDataV3 {
  lastModified: number
}

async function uploadLists(path: string, listsData: LX.List.ListDataFull): Promise<number> {
  const timestamp = Date.now()
  const { playStats, downloadTasks } = nextListsUploadExtraData ?? (await getAllDataForSync())
  nextListsUploadExtraData = null
  const dataObject: Record<string, any> = {
    version: '2',
    lastModified: timestamp,
    data: listsData,
  }
  if (settingState.setting['sync.webdav.syncPlayStats']) {
    dataObject.playStats = playStats
  }
  if (settingState.setting['sync.webdav.syncDownloadTasks']) {
    dataObject.downloadTasks = downloadTasks
  }
  await webdav.uploadFile(path, JSON.stringify(dataObject))
  updateSetting({ 'sync.webdav.lastSyncTimeLists': timestamp })
  return timestamp
}

async function uploadSettings(path: string): Promise<number> {
  const timestamp = Date.now()
  const { settings, privateFiles, themesData } = await getAllDataForSync()
  const completeSettings = filterSensitiveSettingsForSync({ ...defaultSetting, ...settings })
  const payload: Record<string, any> = {
    version: '2',
    lastModified: timestamp,
    data: completeSettings,
  }
  if (settingState.setting['sync.webdav.syncThemes']) {
    payload.privateFiles = privateFiles
    payload.themesData = themesData
  }
  await webdav.uploadFile(path, JSON.stringify(payload))
  return timestamp
}

async function uploadUserApis(path: string): Promise<number> {
  const timestamp = Date.now()
  const { userApis } = await getAllDataForSync()
  await webdav.uploadFile(
    path,
    JSON.stringify({ version: '2', lastModified: timestamp, data: userApis })
  )
  return timestamp
}

const legacyPlayHistoryToStats = (history: unknown): LX.Player.PlayStatsItem[] | undefined => {
  const stats = restoreCompatiblePlayStats(undefined, history)
  return stats.length ? stats : undefined
}

const normalizeRemoteListsData = (value: unknown): ListsSyncFile => {
  const remoteData = value && typeof value === 'object' ? (value as Partial<ListsSyncFile>) : {}
  return {
    lastModified:
      typeof remoteData.lastModified === 'number' && Number.isFinite(remoteData.lastModified)
        ? remoteData.lastModified
        : 0,
    data: validateListBackup(remoteData.data),
    playStats: restoreCompatiblePlayStats(remoteData.playStats, remoteData.playHistory),
    playHistory: Array.isArray(remoteData.playHistory) ? remoteData.playHistory : undefined,
    downloadTasks: Array.isArray(remoteData.downloadTasks) ? remoteData.downloadTasks : undefined,
  }
}

const mergePlayStats = (
  localStats: LX.Player.PlayStatsItem[],
  remoteStats?: LX.Player.PlayStatsItem[]
) => {
  const statsMap = new Map<string, LX.Player.PlayStatsItem>()
  for (const item of remoteStats ?? []) statsMap.set(item.id, item)
  for (const item of localStats) statsMap.set(item.id, item)
  return [...statsMap.values()].sort((a, b) => b.playedAt - a.playedAt).slice(0, 30000)
}

const mergeDownloadTasks = (
  localTasks: LX.Download.DownloadTask[],
  remoteTasks?: LX.Download.DownloadTask[]
) => {
  const taskMap = new Map<string, LX.Download.DownloadTask>()
  for (const task of remoteTasks ?? []) taskMap.set(task.id, task)
  for (const task of localTasks) taskMap.set(task.id, task)
  return normalizeDownloadTasksForSync(
    [...taskMap.values()].sort((a, b) => b.createdAt - a.createdAt)
  )
}

const mergeDownloadTasksForLocal = (
  localTasks: LX.Download.DownloadTask[],
  remoteTasks?: LX.Download.DownloadTask[]
) => {
  const taskMap = new Map<string, LX.Download.DownloadTask>()
  for (const task of normalizeRemoteSyncedDownloadTasks(remoteTasks ?? []))
    taskMap.set(task.id, task)
  for (const task of localTasks) taskMap.set(task.id, task)
  return [...taskMap.values()].sort((a, b) => b.createdAt - a.createdAt)
}

const getRemoteDownloadTasksForLocal = (remoteTasks: LX.Download.DownloadTask[]) => {
  const localTaskMap = new Map(downloadState.tasks.map((task) => [task.id, task]))
  return normalizeRemoteSyncedDownloadTasks(remoteTasks)
    .map((task) => {
      const localTask = localTaskMap.get(task.id)
      if (!localTask) return task
      return {
        ...task,
        status: localTask.status,
        errorMsg: localTask.errorMsg,
        progress: localTask.progress,
        metadataStatus: localTask.metadataStatus,
        isRemoteSynced: localTask.isRemoteSynced,
      }
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

const getMergedExtraData = async (remoteData: ListsSyncFile): Promise<ListsSyncExtraData> => {
  await loadPlayStats()
  const localStats = settingState.setting['sync.webdav.syncPlayStats'] ? getPlayStatsList() : []
  return {
    playStats: settingState.setting['sync.webdav.syncPlayStats']
      ? mergePlayStats(localStats, remoteData.playStats)
      : [],
    downloadTasks: settingState.setting['sync.webdav.syncDownloadTasks']
      ? mergeDownloadTasks(downloadState.tasks, remoteData.downloadTasks)
      : [],
  }
}

const getLocalExtraDataForSync = async (): Promise<ListsSyncExtraData> => {
  await loadPlayStats()
  return {
    playStats: settingState.setting['sync.webdav.syncPlayStats'] ? getPlayStatsList() : [],
    downloadTasks: settingState.setting['sync.webdav.syncDownloadTasks']
      ? normalizeDownloadTasksForSync(downloadState.tasks)
      : [],
  }
}

const hasLocalExtraDataChanges = async (remoteData: ListsSyncFile) => {
  const localExtra = await getLocalExtraDataForSync()
  const remoteStats = settingState.setting['sync.webdav.syncPlayStats']
    ? (remoteData.playStats ?? [])
    : []
  const remoteDownloads = settingState.setting['sync.webdav.syncDownloadTasks']
    ? normalizeDownloadTasksForSync(remoteData.downloadTasks ?? [])
    : []
  return (
    JSON.stringify({ playStats: localExtra.playStats, downloadTasks: localExtra.downloadTasks }) !==
    JSON.stringify({ playStats: remoteStats, downloadTasks: remoteDownloads })
  )
}

async function applySyncedExtraData(remoteData: ListsSyncFile) {
  if (settingState.setting['sync.webdav.syncPlayStats'] && Array.isArray(remoteData.playStats)) {
    await replacePlayStats(remoteData.playStats)
  }
  if (
    settingState.setting['sync.webdav.syncDownloadTasks'] &&
    Array.isArray(remoteData.downloadTasks)
  ) {
    const tasks = getRemoteDownloadTasksForLocal(remoteData.downloadTasks)
    downloadState.tasks = tasks
    await saveDownloadTasks(tasks)
    global.app_event.download_list_changed()
  }
}

async function applyMergedExtraData(remoteData: ListsSyncFile) {
  if (settingState.setting['sync.webdav.syncPlayStats']) {
    await loadPlayStats()
    await replacePlayStats(mergePlayStats(getPlayStatsList(), remoteData.playStats))
  }

  if (settingState.setting['sync.webdav.syncDownloadTasks']) {
    const tasks = mergeDownloadTasksForLocal(downloadState.tasks, remoteData.downloadTasks)
    downloadState.tasks = tasks
    await saveDownloadTasks(tasks)
    global.app_event.download_list_changed()
  }
}

export async function manualUploadBackup() {
  if (isSyncing) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const selection = getWebDAVSelection()
  if (!Object.values(selection).some(Boolean)) {
    toast('请至少选择一项同步内容')
    return
  }
  const confirm = await confirmDialog({
    title: '确认上传',
    message: '这将使用所选本地数据覆盖 WebDAV 云端备份，确定要继续吗？',
    confirmButtonText: '上传',
  })
  if (!confirm) return
  isSyncing = true
  toast('开始上传备份...')

  try {
    const timestamp = Date.now()
    const data = await getAllDataForSync(selection)
    for await (const file of createWebDAVBackupFiles(data, selection, timestamp)) {
      const path = getRemoteBackupPartPath(file.name)
      if (file.binary) {
        await webdav.uploadBinaryFile(path, file.content as Uint8Array)
      } else {
        await webdav.uploadFile(path, file.content as string)
      }
    }
    updateSetting({ 'sync.webdav.lastSyncTimeLists': timestamp })
    toast('WebDAV 备份上传成功！')
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    webDAVLog.error(`manual_backup_upload_failed reason=${message}`)
    toast(`上传失败: ${message}`, 'long')
  } finally {
    isSyncing = false
  }
}

export async function manualDownloadBackup() {
  if (isSyncing) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const selection = getWebDAVSelection()
  if (!Object.values(selection).some(Boolean)) {
    toast('请至少选择一项同步内容')
    return
  }
  const confirm = await confirmDialog({
    title: '确认下载',
    message: '这将使用 WebDAV 云端备份覆盖所选本地数据，确定要继续吗？',
    confirmButtonText: '下载',
  })
  if (!confirm) return
  isSyncing = true
  toast('开始下载备份...')

  try {
    const parts = []
    for (const name of getSelectedWebDAVBackupFileNames(selection)) {
      const candidates = [name, WEBDAV_BACKUP_FILE_ALIASES[name]].filter(
        (candidate): candidate is string => !!candidate
      )
      let content: string | null = null
      let resolvedName = name
      for (const candidate of candidates) {
        const isZip = candidate.endsWith('.zip')
        content = isZip
          ? await webdav.downloadBinaryFile(getRemoteBackupPartPath(candidate))
          : await webdav.downloadFile(getRemoteBackupPartPath(candidate))
        if (content) {
          resolvedName = candidate
          break
        }
      }
      if (!content) continue
      parts.push(
        resolvedName.endsWith('.zip')
          ? parseWebDAVZipFile(resolvedName, content)
          : parseWebDAVJsonFile(resolvedName, content)
      )
    }

    let data: LX.ConfigFile.AllDataV3['data'] | null = null
    let lastModified = 0
    if (parts.length) {
      data = { selection }
      for (const part of parts) {
        data = mergeBackupPart(data, part)
        lastModified = Math.max(lastModified, part.lastModified)
      }
    } else {
      const legacyContent = await webdav.downloadFile(getRemoteBackupFilePath())
      if (!legacyContent) {
        toast('云端未找到备份文件')
        return
      }
      const backup = JSON.parse(legacyContent) as WebDAVBackupFile
      if (backup.type !== 'allData_v3' || !backup.data) throw new Error('云端备份格式无效')
      data = backup.data
      lastModified = backup.lastModified
    }
    await withAutoSyncSuppressed(() => restoreBackupData(data, selection))
    updateSetting({ 'sync.webdav.lastSyncTimeLists': lastModified || Date.now() })
    resetClientAfterRestore(selection)
    toast('WebDAV 备份下载成功，部分设置需要重启后生效')
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    webDAVLog.error(`manual_backup_download_failed reason=${message}`)
    toast(`下载失败: ${message}`, 'long')
  } finally {
    isSyncing = false
  }
}

const resetClientAfterRestore = (selection: LX.ConfigFile.BackupSelection) => {
  if (selection.webAccounts) webdav.resetClient()
}

export async function manualUploadSettingsAndApis() {
  if (isSyncing) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const confirm = await confirmDialog({
    title: '确认上传',
    message: '这将使用本地的“设置”和“自定义音源”完全覆盖云端的数据，此操作不可逆，确定要继续吗？',
    confirmButtonText: '上传',
  })
  if (!confirm) return

  isSyncing = true
  toast('开始上传...')
  try {
    await uploadSettings(getRemoteSettingsFilePath())
    await uploadUserApis(getRemoteUserApisFilePath())
    toast('上传成功！')
  } catch (error: any) {
    webDAVLog.error(`manual_upload_failed reason=${error.stack ?? error.message}`)
    toast(`上传失败: ${error.message}`, 'long')
  } finally {
    isSyncing = false
  }
}

export async function manualDownloadSettingsAndApis() {
  if (isSyncing) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const confirm = await confirmDialog({
    title: '确认下载',
    message: '这将使用云端的“设置”和“自定义音源”完全覆盖本地的数据，此操作不可逆，确定要继续吗？',
    confirmButtonText: '下载',
  })
  if (!confirm) return

  isSyncing = true
  toast('开始下载...')
  try {
    const settingsContent = await webdav.downloadFile(getRemoteSettingsFilePath())
    if (settingsContent) {
      const remoteSettings = JSON.parse(settingsContent)
      updateSetting(filterSensitiveSettingsForSync(remoteSettings?.data ?? {}))
    } else {
      toast('云端未找到设置文件，跳过设置同步')
    }

    const userApisContent = await webdav.downloadFile(getRemoteUserApisFilePath())
    if (userApisContent) {
      const remoteUserApis = JSON.parse(userApisContent)
      await overwriteUserApis(remoteUserApis.data)
    } else {
      toast('云端未找到自定义音源文件，跳过音源同步')
    }
    toast('下载同步完成！')
  } catch (error: any) {
    webDAVLog.error(`manual_download_failed reason=${error.stack ?? error.message}`)
    toast(`下载失败: ${error.message}`, 'long')
  } finally {
    isSyncing = false
  }
}

export async function manualUploadLists() {
  if (isSyncing) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const confirm = await confirmDialog({
    title: '确认上传歌单',
    message: '这将使用本地的“所有歌单”完全覆盖云端的数据，此操作不可逆，确定要继续吗？',
    confirmButtonText: '上传',
  })
  if (!confirm) return

  isSyncing = true
  toast('开始上传歌单...')
  try {
    const { lists } = await getAllDataForSync()
    if (!lists) throw new Error('本地歌单数据不可用')
    await uploadLists(getRemoteListsFilePath(), lists)
    await clearOperationQueue()
    toast('歌单上传成功！')
  } catch (error: any) {
    webDAVLog.error(`manual_upload_lists_failed reason=${error.stack ?? error.message}`)
    toast(`上传失败: ${error.message}`, 'long')
  } finally {
    isSyncing = false
  }
}

export async function manualDownloadLists() {
  if (isSyncing) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const confirm = await confirmDialog({
    title: '确认下载歌单',
    message: '这将使用云端的“所有歌单”完全覆盖本地的数据，此操作不可逆，确定要继续吗？',
    confirmButtonText: '下载',
  })
  if (!confirm) return

  isSyncing = true
  toast('开始下载歌单...')
  try {
    const content = await webdav.downloadFile(getRemoteListsFilePath())
    if (!content) {
      toast('云端未找到歌单文件')
      return
    }
    const remoteData = normalizeRemoteListsData(JSON.parse(content))
    await withAutoSyncSuppressed(() => overwriteListFull(remoteData.data))
    await withAutoSyncSuppressed(() => applySyncedExtraData(remoteData))
    await clearOperationQueue()
    updateSetting({ 'sync.webdav.lastSyncTimeLists': remoteData.lastModified })
    toast('歌单下载同步完成！')
  } catch (error: any) {
    webDAVLog.error(`manual_download_lists_failed reason=${error.stack ?? error.message}`)
    toast(`下载失败: ${error.message}`, 'long')
  } finally {
    isSyncing = false
  }
}

export async function triggerWebDAVSync(isManual = false) {
  if (!isManual) return uploadSelectedBackup()
  if (isSyncing) {
    toast('正在同步中，请稍后...')
    return false
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return false
  }
  const selection = getWebDAVSelection()
  if (!Object.values(selection).some(Boolean)) {
    toast('请至少选择一项同步内容')
    return false
  }
  isSyncing = true
  if (isManual) toast('开始同步歌单...')

  const remoteListsPath = getRemoteListsFilePath()

  try {
    const remoteListsContent = await webdav.downloadFile(remoteListsPath)
    const localOpQueue = getOperationQueue()

    if (remoteListsContent === null) {
      const { lists } = await getAllDataForSync()
      if (!lists) throw new Error('本地歌单数据不可用')
      await uploadLists(remoteListsPath, lists)
      await clearOperationQueue()
      if (isManual) toast('歌单上传成功！')
    } else {
      const remoteData = normalizeRemoteListsData(JSON.parse(remoteListsContent))
      const remoteTimestamp = remoteData.lastModified
      const localTimestamp = settingState.setting['sync.webdav.lastSyncTimeLists'] ?? 0

      if (localTimestamp === 0) {
        const userChoice = await confirmDialog({
          title: '首次同步确认',
          message:
            '云端已存在歌单数据。由于这是该设备上首次同步，请选择您的操作：\n\n“下载”：将使用云端数据覆盖本地（推荐用于恢复数据）。\n“上传”：将使用本地数据覆盖云端（请务必确认本地数据是您最终想要的版本）。',
          cancelButtonText: '下载云端并覆盖本地',
          confirmButtonText: '上传本地并覆盖云端',
        })

        if (userChoice === true) {
          const { lists: currentLocalLists } = await getAllDataForSync()
          if (!currentLocalLists) throw new Error('本地歌单数据不可用')
          await uploadLists(remoteListsPath, currentLocalLists)
          await clearOperationQueue()
          toast('本地歌单已上传覆盖云端！')
          return
        } else if (userChoice === false) {
          await withAutoSyncSuppressed(() => overwriteListFull(remoteData.data))
          await withAutoSyncSuppressed(() => applySyncedExtraData(remoteData))
          await clearOperationQueue()
          updateSetting({ 'sync.webdav.lastSyncTimeLists': remoteTimestamp })
          toast('已从云端同步歌单数据到本地！')
          return
        } else {
          if (isManual) toast('同步已取消')
          return
        }
      }

      const hasRemoteUpdate = remoteTimestamp > localTimestamp
      const hasLocalChanges =
        localOpQueue.length > 0 || listsChanged || (await hasLocalExtraDataChanges(remoteData))

      if (hasRemoteUpdate) {
        let mergedData = remoteData.data
        let conflictOccurred = false

        if (hasLocalChanges) {
          nextListsUploadExtraData = await getMergedExtraData(remoteData)
          try {
            for (const op of localOpQueue) {
              mergedData = await applyListOperation(mergedData, op)
            }
          } catch (error: any) {
            conflictOccurred = true
            webDAVLog.error(
              '[Sync] A true conflict occurred during operation merge:',
              error.message
            )
          }
        }

        if (conflictOccurred) {
          nextListsUploadExtraData = null
          const userChoice = await confirmDialog({
            title: '同步冲突',
            message:
              '云端和本地的歌单修改无法自动合并。请选择要保留的版本：\n\n为防止意外，建议在操作前先备份当前歌单。',
            cancelButtonText: '云端覆盖本地',
            confirmButtonText: '本地覆盖云端',
          })
          if (userChoice === true) {
            const { lists: currentLocalLists } = await getAllDataForSync()
            if (!currentLocalLists) throw new Error('本地歌单数据不可用')
            await uploadLists(remoteListsPath, currentLocalLists)
            await clearOperationQueue()
            toast('已强制使用本地歌单覆盖云端！')
          } else if (userChoice === false) {
            await withAutoSyncSuppressed(() => overwriteListFull(remoteData.data))
            await withAutoSyncSuppressed(() => applySyncedExtraData(remoteData))
            await clearOperationQueue()
            updateSetting({ 'sync.webdav.lastSyncTimeLists': remoteTimestamp })
            toast('已从云端同步歌单，本地更改已放弃！')
          } else {
            toast('操作已取消')
          }
        } else {
          await overwriteListFull(mergedData)
          if (hasLocalChanges) {
            await uploadLists(remoteListsPath, mergedData)
            await applyMergedExtraData(remoteData)
            if (isManual) toast('歌单合并同步成功！')
          } else {
            await withAutoSyncSuppressed(() => applySyncedExtraData(remoteData))
            if (isManual) toast('歌单已从云端同步！')
          }
          await clearOperationQueue()
        }
      } else if (hasLocalChanges) {
        const { lists: currentLocalLists } = await getAllDataForSync()
        if (!currentLocalLists) throw new Error('本地歌单数据不可用')
        await uploadLists(remoteListsPath, currentLocalLists)
        await clearOperationQueue()
        if (isManual) toast('本地歌单已上传！')
      } else if (isManual) {
        toast('歌单已是最新，无需同步')
      }
    }
  } catch (error: any) {
    webDAVLog.error(`sync_failed reason=${error.stack ?? error.message}`)
    toast(`同步失败: ${error.message}`, 'long')
  } finally {
    isSyncing = false
  }
}
