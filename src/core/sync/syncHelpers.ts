import { getListMusics, overwriteListFull } from '@/core/list'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import defaultSetting from '@/config/defaultSetting'
import { LIST_IDS, storageDataPrefix } from '@/config/constant'
import { getPlayHistory, isPlayStatsStorageKey } from '@/utils/data'
import { getPlayStatsRange, replacePlayStats } from '@/core/player/playStatsStore'
import {
  normalizeDownloadTasksForSync,
  normalizeRemoteSyncedDownloadTasks,
  saveDownloadTasks,
} from '@/utils/data/download'
import downloadState from '@/store/download/state'
import { getOneDriveAuth, saveOneDriveAuth } from '@/core/oneDrive/auth'
import { updateSetting } from '@/core/common'
import { devicePlayDetailProfileKeys, playDetailProfileShadowKeys } from '@/core/playDetailProfile'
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
  'common.linglanApiKey',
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
  'common.linglanApiKey',
  'sync.webdav.password',
]

const DEVICE_LOCAL_SETTING_KEYS: Array<keyof LX.AppSetting> = [
  'my_page.localUserAvatar', 'sync.webdav.cookieIntents', 'sync.webdav.ignoredSettings', 'sync.webdav.ignoredSettingRevisions',
]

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

const DEVICE_SOURCE_KEYS = new Set<keyof LX.AppSetting>(['common.apiSource', 'common.apiSourceMode', 'common.apiSourceBySource'])

const BACKUP_APP_STORAGE_KEYS = [
  storageDataPrefix.fontSize,
  'personalDailyRec.enabled',
  'roamRecSettings',
  'stylizedRecSettings',
  storageDataPrefix.dislikeList,
  'local_music_ui_prefs',
  'equalizerConfig',
  'equalizerCustomPresets',
  'audioFxConfig',
  'lx_music_source_test_keywords',
  'lx_music_source_test_ids',
  'lx_music_source_test_settings',
  'debug_panel_log_filters',
] as const

const collectBackupAppStorage = async (): Promise<Record<string, unknown> | undefined> => {
  const snapshot: Record<string, unknown> = {}
  for (const key of BACKUP_APP_STORAGE_KEYS) {
    const value = await getData<unknown>(key).catch(() => null)
    if (value !== null && value !== undefined) snapshot[key] = value
  }
  return Object.keys(snapshot).length ? snapshot : undefined
}

export type WebDAVOrdinaryDomain = 'settings' | 'themes' | 'images'
const DEVICE_WEBDAV_KEYS = new Set([
  ...BACKUP_COOKIE_KEYS, ...BACKUP_WEBDAV_KEYS, ...DEVICE_LOCAL_SETTING_KEYS, ...DEVICE_SOURCE_KEYS, ...devicePlayDetailProfileKeys,
  'version', 'download.path',
  'common.localMusic.scanFolders', 'common.localMusic.blockFolders', 'common.localMusic.onlyScanFolders',
  'localRec.favorites', 'localRec.dislikes', 'localRec.dailyCache',
  'common.xiaomusic_did', 'common.xiaomusic_last_url', 'common.xiaomusic_last_time',
  'common.customAppIconPath', 'common.customAppIconTransform', 'player.debugLyricOverlay', 'playDetail.bgTuneRev',
  'common.lastOnlinePlaylistNavId', 'common.lastDriveNavId',
  'common.isAgreePact', 'common.useSystemFileSelector', 'common.localMusic.useMediaStore',
  'common.localMusic.blockEnabled', 'common.isCarMode', 'common.lockLandscape',
  'common.autoLandscapeOnCar', 'common.xiaoai_cast', 'common.xiaoai_enabled', 'common.sectionExpandedStatus',
  'common.isEnableLog', 'common.isEnableAccountLog', 'common.isEnablePlayerLog',
  'common.isEnableSearchLog', 'common.isEnableSyncLog', 'common.isEnableXiaoaiLog',
  'common.isEnablePluginLog', 'debug.showRelaySetting', 'debug.showCkRefresh', 'debug.showLiquidGlass',
  'player.debugCacheMode', 'player.debugInjectFakeUrl', 'player.isEnableAudioFxLog',
  'player.volume', 'player.timeoutExit', 'player.floatingPlayerLeftMargin',
  'player.floatingPlayerBottomMargin', 'player.cacheSize',
  'desktopLyric.enable', 'desktopLyric.isLock', 'desktopLyric.position.x', 'desktopLyric.position.y',
  'desktopLyric.width', 'desktopLyric.maxLineNum', 'desktopLyric.style.fontSize',
  'desktopLyric.style.opacity',
  'download.concurrentCount', 'localRec.statsOpen', 'localRec.statsRange',
  'common.localMusic.enableDurationFilter', 'common.localMusic.minDuration', 'common.homeFeedSource', 'common.myPageSource',
  'player.startupAutoPlay', 'player.startupPushPlayDetailScreen', 'player.timeoutExitPlayed', 'player.isHandleAudioFocus',
  'player.isShowBluetoothLyric', 'playDetail.isKeepAwake', 'player.isEnableSoundSetting', 'player.liquidGlassEnabled',
  'player.liquidGlassOpacity', 'player.liquidGlassShadow', 'player.liquidGlassStyle', 'player.liquidGlassEffect', 'player.liquidGlassTintOpacity',
  'common.autoHidePlayBar', 'common.showBackBtn', 'common.xiaomusic_card_bg_opacity', 'common.navOrder', 'localRec.pageLayout',
  'player.isShowNotificationImage', 'playDetail.bgMaskStyle', 'list.isSaveScrollLocation',
  'menu.moveTo', 'menu.changePosition', 'menu.changeSource',
])
export const webdavSettingDomain = (key: string): WebDAVOrdinaryDomain | undefined => {
  if (!Object.prototype.hasOwnProperty.call(defaultSetting, key) ||
      key.startsWith('sync.') || key.startsWith('common.xiaomi_') || DEVICE_WEBDAV_KEYS.has(key)) return
  if (key === 'theme.customBgPicPath') return 'images'
  if (key.startsWith('theme.') || key === 'common.isAutoTheme' || key === 'common.isDarkTheme') return 'themes'
  return 'settings'
}

// Shadow fields remain individually ignorable, but only the profile object is synchronized.
export const webdavSyncSettingDomain = (key: string) =>
  playDetailProfileShadowKeys.has(key) ? undefined : webdavSettingDomain(key)

export const webdavThemeSettingKeys = new Set([
  'theme.dynamicBg', 'theme.dynamicBgGlobal', 'theme.fontShadow', 'theme.isLandscapeStretch',
  'theme.bottomPlayerBgOpacity', 'theme.bottomPlayerBgRadius', 'theme.searchTipOpacity',
])
export const webdavThemeDarkKeys = ['common.isAutoTheme', 'common.isDarkTheme'] as const
const webdavThemeUnit = (key: string) => webdavThemeSettingKeys.has(key) ? key :
  webdavThemeDarkKeys.some(item => item === key) ? 'darkMode' : 'pack'
export const webdavSettingItemId = (key: string) => {
  const domain = webdavSettingDomain(key)
  return domain === 'settings' ? 'settings:' + key : domain === 'themes' ? 'themes:' + webdavThemeUnit(key) : undefined
}
export const isWebDAVIgnoreItem = (id: string) => {
  if (id.startsWith('settings:')) return webdavSettingItemId(id.slice(9)) === id
  if (!id.startsWith('themes:')) return false
  const key = id.slice(7)
  return key === 'pack' || key === 'darkMode' || webdavThemeSettingKeys.has(key)
}

export const isWebDAVComparedItem = (id: string) => isWebDAVIgnoreItem(id) &&
  (!id.startsWith('settings:') || !playDetailProfileShadowKeys.has(id.slice(9)))

export const getWebDAVIgnoreItems = () => {
  const items = new Set<string>()
  for (const key of Object.keys(defaultSetting)) {
    const id = webdavSettingItemId(key)
    if (id && isWebDAVIgnoreItem(id)) items.add(id)
  }
  return [...items]
}

export type WebDAVSettingScope = { ignored: string[]; revisions: Record<string, number> }
export const filterWebDAVSettingScope = (domain: 'settings' | 'themes', scope: WebDAVSettingScope): WebDAVSettingScope => ({
  ignored: scope.ignored.filter(key => isWebDAVIgnoreItem(domain + ':' + key)),
  revisions: Object.fromEntries(Object.entries(scope.revisions).filter(([key]) => isWebDAVIgnoreItem(domain + ':' + key))),
})
export const getWebDAVSettingScope = (domain: 'settings' | 'themes'): WebDAVSettingScope => {
  const prefix = domain + ':'
  const setting: LX.AppSetting = settingState.setting
  return filterWebDAVSettingScope(domain, {
    ignored: [...new Set((setting['sync.webdav.ignoredSettings'] ?? [])
      .filter(id => id.startsWith(prefix)).map(id => id.slice(prefix.length)))].sort(),
    revisions: Object.fromEntries(Object.entries(setting['sync.webdav.ignoredSettingRevisions'] ?? {})
      .filter(([id]) => id.startsWith(prefix)).map(([id, revision]) => [id.slice(prefix.length), revision])),
  })
}
const profilesKey = 'playDetail.profiles'
// Applying a profile or changing its layout can regenerate the displayed shadow fields.
// Submit their conflicting choices together so an unselected shadow cannot be overwritten.
export const filterWebDAVSettingSelections = <T extends { id: string }>(rows: T[], picked: T[]): T[] => {
  const activatesProfile = (id: string) => id === 'settings:' + profilesKey || id === 'settings:playDetail.style.newUI'
  if (!rows.some(row => activatesProfile(row.id))) return picked
  const related = (id: string) => activatesProfile(id) ||
    (id.startsWith('settings:') && playDetailProfileShadowKeys.has(id.slice(9)))
  const selected = new Set(picked.map(row => row.id))
  return rows.some(row => related(row.id) && !selected.has(row.id)) ? picked.filter(row => !related(row.id)) : picked
}
export const isIgnoredWebDAVUnit = (key: string, scope: WebDAVSettingScope) =>
  scope.ignored.includes(key) || (scope.ignored.includes(profilesKey) && playDetailProfileShadowKeys.has(key))
// The profile itself is still one compared object. Changing any of its excluded
// shadows invalidates that comparison; a whole-profile ignore also covers shadows.
export const sameWebDAVSettingRevision = (key: string, before: WebDAVSettingScope, after: WebDAVSettingScope) => {
  const same = (id: string) => (before.revisions[id] ?? 0) === (after.revisions[id] ?? 0)
  return same(key) && (key === profilesKey ? [...playDetailProfileShadowKeys].every(same) :
    !playDetailProfileShadowKeys.has(key) || same(profilesKey))
}
export const hasWebDAVSettingUnits = (domain: 'settings' | 'themes', scope: WebDAVSettingScope) =>
  domain === 'themes' ? [...webdavThemeSettingKeys, 'darkMode', 'pack'].some(key => !scope.ignored.includes(key)) :
    Object.keys(settingState.setting).some(key => webdavSyncSettingDomain(key) === 'settings' && !isIgnoredWebDAVUnit(key, scope))
export const isIgnoredWebDAVItem = (id: string) => {
  const list: string[] = settingState.setting['sync.webdav.ignoredSettings'] ?? []
  return list.includes(id) || (list.includes('settings:' + profilesKey) &&
    id.startsWith('settings:') && playDetailProfileShadowKeys.has(id.slice(9)))
}

const filterWebDAVSettings = (settings: Partial<LX.AppSetting>, domain: WebDAVOrdinaryDomain) =>
  Object.fromEntries(Object.entries(settings).filter(([key]) => webdavSyncSettingDomain(key) === domain)) as Partial<LX.AppSetting>

export const filterWebDAVSystemSettings = (settings: Partial<LX.AppSetting>) => filterWebDAVSettings(settings, 'settings')
export const getWebDAVThemeSettings = () => filterWebDAVSettings(settingState.setting, 'themes')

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

type BackupData = LX.ConfigFile.AllDataV3['data']
const resourceDirs = (domain: 'themes' | 'images') => domain === 'themes' ? ['fonts'] : ['theme_images', 'backgrounds']
const relativeResourcePath = (path: string, roots: string[]) => {
  const clean = path.replace(/\\/g, '/')
  const segments = clean.split('/')
  if (!roots.includes(segments[0]) || segments.length < 2 ||
      segments.some(segment => !segment || segment === '.' || segment === '..' || segment.includes(':'))) return
  return segments.join('/')
}

// Older mobile backups used absolute file URIs. Only recover the managed suffix,
// never transfer the source device's private storage prefix.
const managedPath = (value: string, roots: string[]) => {
  const path = value.replace(/^file:\/\//, '').replace(/\\/g, '/')
  if (!path.startsWith('/')) return relativeResourcePath(path, roots)
  const rootIndex = roots.reduce((index, root) => Math.max(index, path.lastIndexOf('/' + root + '/')), -1)
  return rootIndex < 0 ? undefined : relativeResourcePath(path.slice(rootIndex + 1), roots)
}

const portableThemes = (value: unknown): LX.Theme[] => {
  if (!Array.isArray(value)) throw new Error('主题数据格式无效')
  return value.map(item => {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' ||
        typeof item.isDark !== 'boolean' || !item.config?.themeColors || !item.config?.extInfo) {
      throw new Error('主题数据格式无效')
    }
    const theme: LX.Theme = JSON.parse(JSON.stringify(item))
    for (const config of [theme.config, theme.darkConfig]) {
      if (!config) continue
      for (const [key, dir] of [['font-family', 'fonts'], ['bg-image', 'theme_images'], ['bg-image-landscape', 'theme_images']] as const) {
        const info = config.extInfo as Record<string, unknown>
        const ref = info[key]
        if (typeof ref !== 'string' || !ref) continue
        if (key !== 'font-family' && /^https?:\/\//i.test(ref)) continue
        const relative = ref.startsWith('/') || ref.startsWith('file://')
          ? managedPath(ref, [dir])
          : relativeResourcePath(ref.startsWith(dir + '/') ? ref : dir + '/' + ref, [dir])
        info[key] = relative?.slice(dir.length + 1) ?? ''
      }
    }
    return theme
  })
}

const portableFiles = (files: BackupData['privateFiles'], domain: 'themes' | 'images') => {
  if (files !== undefined && !Array.isArray(files)) throw new Error('资源备份格式无效')
  const roots = resourceDirs(domain)
  const result = new Map<string, LX.ConfigFile.BackupPrivateFile>()
  for (const file of files ?? []) {
    if (!file || typeof file.path !== 'string' || typeof file.data !== 'string') throw new Error('资源备份格式无效')
    const normalized = file.path.replace(/\\/g, '/')
    if (!roots.includes(normalized.split('/')[0])) continue
    const path = relativeResourcePath(normalized, roots)
    if (!path || result.has(path) || file.data.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.data))
      throw new Error('资源路径或内容无效')
    result.set(path, { path, data: file.data })
  }
  return [...result.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
}

// Project every side through the same ownership rule before comparing or applying.
export const projectWebDAVOrdinaryData = (domain: WebDAVOrdinaryDomain, data: BackupData): BackupData => {
  if (data.settings !== undefined && (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings))) {
    throw new Error('设置备份格式无效')
  }
  const settings = filterWebDAVSettings(data.settings ?? {}, domain)
  for (const [key, value] of Object.entries(settings)) {
    const current = defaultSetting[key as keyof LX.AppSetting]
    const kind = (item: unknown) => item === null ? 'null' : Array.isArray(item) ? 'array' : typeof item
    if (key === 'common.langId' ? value !== null && typeof value !== 'string' : kind(value) !== kind(current))
      throw new Error(`设置备份格式无效：${key}`)
  }
  if (domain === 'settings') return { settings }
  const privateFiles = portableFiles(data.privateFiles, domain)
  if (domain === 'themes') return {
    settings,
    ...(data.themesData == null ? {} : { themesData: portableThemes(data.themesData) }),
    privateFiles,
  }
  const background = settings['theme.customBgPicPath']
  if (background !== undefined && typeof background !== 'string') throw new Error('背景设置格式无效')
  if (background) {
    const relative = managedPath(background, resourceDirs('images'))
    if (relative) settings['theme.customBgPicPath'] = relative
    else delete settings['theme.customBgPicPath']
  }
  return { settings, privateFiles }
}

export const refreshWebDAVTheme = async (isCurrent: () => boolean) => {
  const check = () => { if (!isCurrent()) throw new Error('同步内容已变化，请重新查看') }
  const { getTheme } = await import('@/theme/themes')
  const { applyTheme } = await import('@/core/theme')
  check()
  const theme = await getTheme()
  check()
  await applyTheme(theme)
}

export const applyWebDAVResourceData = async (
  domain: 'themes' | 'images', data: BackupData, isCurrent: () => boolean,
  applySettings: (settings: Partial<LX.AppSetting>) => Promise<void>,
) => {
  const check = () => { if (!isCurrent()) throw new Error('同步内容已变化，请重新查看') }
  const selected = projectWebDAVOrdinaryData(domain, data)
  const { replaceSyncedThemes } = await import('@/theme/themes')
  await replaceSyncedThemes(domain === 'themes' ? selected.themesData : undefined, isCurrent, async () => {
    for (const file of selected.privateFiles ?? []) {
      check()
      const path = `${privateStorageDirectoryPath}/${file.path}`
      await mkdir(path.slice(0, path.lastIndexOf('/')))
      check()
      // Restore only received paths; files not in the pack remain untouched.
      await writeFile(path, file.data, 'base64')
    }
  })
  check()
  const settings = selected.settings ?? {}
  if (domain === 'images' && settings['theme.customBgPicPath']) {
    const background = settings['theme.customBgPicPath']
    const localPath = `${privateStorageDirectoryPath}/${background}`
    if (selected.privateFiles?.some(file => file.path === background) && await existsFile(localPath))
      settings['theme.customBgPicPath'] = 'file://' + localPath
    else delete settings['theme.customBgPicPath']
  }
  check()
  if (Object.keys(settings).length) await applySettings(settings)
  await refreshWebDAVTheme(isCurrent)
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
    userApis: true,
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
      data.recognitionSource = await musicRecognition.getRecognitionSource()
      const appStorage = await collectBackupAppStorage()
      if (appStorage) data.appStorage = appStorage
    }
  }
  if (!webdav && actualSelection.userApis) {
    data.userApis = await getUserApiBackupSnapshot()
  }
  const privateDirs: string[] = []
  if (actualSelection.themes) privateDirs.push('fonts')
  if (actualSelection.images) privateDirs.push('theme_images', 'backgrounds')
  if (privateDirs.length) {
    if (!webdav) data.privateStorageRoot = privateStorageDirectoryPath
    data.privateFiles = await collectPrivateFiles(privateDirs)
  }
  if (actualSelection.themes) {
    data.themesData = (await getData('@theme', webdav)) as LX.Theme[] | undefined
    if (webdav) {
      data.themesData ??= []
      data.settings = { ...data.settings, ...getWebDAVThemeSettings() }
    }
  }
  if (webdav && actualSelection.images) {
    data.settings = { ...data.settings, ...filterWebDAVSettings(settingState.setting, 'images') }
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
      const { applyPlayHistory } = await import('@/core/player/playHistory')
      await applyPlayHistory(data.playHistory, undefined, true)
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
      await Promise.allSettled([
        import('@/utils/debugLog').then(m => m.reloadLogFilters()),
        import('@/screens/Home/Views/LocalMusic/uiPrefs').then(m => m.resetUIPrefsCache()),
        import('@/utils/equalizer').then(m => m.resetEqConfigCache()),
        import('@/utils/audioFx').then(m => m.resetAudioFxConfigCache()),
        import('@/features/personal-daily/core/deps').then(m => m.reloadPersonalDailyEnabled()),
      ])
    }
    if (data.settings) {
      const settings = filterBackupSettings(data.settings)
      if (!selection.userApis || !data.userApis) {
        for (const key of DEVICE_SOURCE_KEYS) delete settings[key]
      }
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
    if (data.recognitionSource) {
      await musicRecognition.setRecognitionSource(data.recognitionSource)
    }
  }

  if (selection.userApis && data.userApis) await overwriteUserApis(data.userApis)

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
    const { replaceSyncedThemes } = await import('@/theme/themes')
    await replaceSyncedThemes(data.themesData, () => true)
  }
}
