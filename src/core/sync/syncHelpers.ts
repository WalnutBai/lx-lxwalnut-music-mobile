import { getListMusics, overwriteListFull } from '@/core/list'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import { LIST_IDS } from '@/config/constant'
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

export const getAllDataForSync = async (selection?: LX.ConfigFile.BackupSelection) => {
  const actualSelection = selection ?? {
    lists: true,
    playStats: true,
    downloadTasks: true,
    settings: true,
    cookies: false,
    webAccounts: false,
  }
  const data: LX.ConfigFile.AllDataV3['data'] = { selection: actualSelection }
  if (actualSelection.lists) {
    const defaultList = await getListMusics(listState.defaultList.id)
    const loveList = await getListMusics(listState.loveList.id)
    const tempList = await getListMusics(LIST_IDS.TEMP)
    const userList = []
    for await (const list of listState.userList) {
      userList.push({ ...list, list: await getListMusics(list.id) })
    }
    data.lists = { defaultList, loveList, userList, tempList }
  }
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
  }
  if (actualSelection.cookies) data.cookies = getBackupCookies(settingState.setting)
  if (actualSelection.webAccounts) {
    data.webAccounts = { webdav: getBackupWebdav(settingState.setting) }
    const oneDriveAuth = await getOneDriveAuth()
    if (oneDriveAuth) data.webAccounts.oneDrive = oneDriveAuth
  }
  return data
}

export const restoreBackupData = async (
  data: LX.ConfigFile.AllDataV3['data'],
  selection: LX.ConfigFile.BackupSelection
) => {
  if (selection.lists && data.lists) await overwriteListFull(data.lists)

  if (selection.playStats) {
    if (Array.isArray(data.playHistory)) {
      await savePlayHistory(data.playHistory)
      global.app_event.playHistoryUpdated()
    }
    if (Array.isArray(data.playStats)) await replacePlayStats(data.playStats)
  }

  if (selection.downloadTasks && Array.isArray(data.downloadTasks)) {
    const tasks = normalizeRemoteSyncedDownloadTasks(data.downloadTasks)
    downloadState.tasks = tasks
    await saveDownloadTasks(tasks)
    global.app_event.download_list_changed()
  }

  if (selection.settings) {
    if (data.settings) updateSetting(filterBackupSettings(data.settings))
    if (data.userApis) await overwriteUserApis(data.userApis)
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
  }
}
