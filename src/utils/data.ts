import {
  getData,
  saveData,
  getAllKeys,
  removeDataMultiple,
  saveDataMultiple,
  removeData,
  getDataMultiple,
} from '@/plugins/storage'
import { DEFAULT_SETTING, LIST_IDS, storageDataPrefix, type NAV_ID_Type } from '@/config/constant'
import { throttle } from './common'
// import { gzip, ungzip } from '@/utils/nativeModules/gzip'
// import { readFile, writeFile, temporaryDirectoryPath, unlink } from '@/utils/fs'
// import { isNotificationsEnabled, openNotificationPermissionActivity, shareText } from '@/utils/nativeModules/utils'
// import { i18n } from '@/plugins/i18n'
// import musicSdk from '@/utils/musicSdk'

const fontSizeKey = storageDataPrefix.fontSize
const themeKey = storageDataPrefix.theme
const playInfoStorageKey = storageDataPrefix.playInfo
const playHistoryStorageKey = storageDataPrefix.playHistory
const playStatsStorageKey = storageDataPrefix.playStats
const userListKey = storageDataPrefix.userList
const viewPrevStateKey = storageDataPrefix.viewPrevState
const listScrollPositionKey = storageDataPrefix.listScrollPosition
const listUpdateInfoKey = storageDataPrefix.listUpdateInfo
const ignoreVersionKey = storageDataPrefix.ignoreVersion
const ignoreVersionFailTipTimeKey = storageDataPrefix.ignoreVersionFailTipTimeKey
const searchSettingKey = storageDataPrefix.searchSetting
const searchHistoryListKey = storageDataPrefix.searchHistoryList
const songListSettingKey = storageDataPrefix.songListSetting
const leaderboardSettingKey = storageDataPrefix.leaderboardSetting
const listPrevSelectIdKey = storageDataPrefix.listPrevSelectId
const syncAuthKeyPrefix = storageDataPrefix.syncAuthKey
const syncHostPrefix = storageDataPrefix.syncHost
const syncHostHistoryPrefix = storageDataPrefix.syncHostHistory
const listPrefix = storageDataPrefix.list
const dislikeListPrefix = storageDataPrefix.dislikeList
const userApiPrefix = storageDataPrefix.userApi
const openStoragePathPrefix = storageDataPrefix.openStoragePath
const selectedManagedFolderPrefix = storageDataPrefix.selectedManagedFolder
const lastSelectQualityKey = storageDataPrefix.lastSelectQuality
const wyUidCachePrefix = storageDataPrefix.wyUidCache
const localAnnouncementIdKey = storageDataPrefix.localAnnouncementId

// const defaultListKey = listPrefix + 'default'
// const loveListKey = listPrefix + 'love'

let listPosition: LX.List.ListPositionInfo
let listPrevSelectId: string
let listUpdateInfo: LX.List.ListUpdateInfo

let searchSetting: (typeof DEFAULT_SETTING)['search']
let songListSetting: (typeof DEFAULT_SETTING)['songList']
let leaderboardSetting: (typeof DEFAULT_SETTING)['leaderboard']
let searchHistoryList: string[]

const saveListPositionThrottle = throttle(() => {
  void saveData(listScrollPositionKey, listPosition)
}, 1000)
const saveSearchSettingThrottle = throttle(() => {
  void saveData(searchSettingKey, searchSetting)
}, 1000)
const saveSearchHistoryThrottle = throttle(() => {
  void saveData(searchHistoryListKey, searchHistoryList)
}, 1000)
const saveSongListSettingThrottle = throttle(() => {
  void saveData(songListSettingKey, songListSetting)
}, 1000)
const saveLeaderboardSettingThrottle = throttle(() => {
  void saveData(leaderboardSettingKey, leaderboardSetting)
}, 1000)
const saveViewPrevStateThrottle = throttle((state) => {
  void saveData(viewPrevStateKey, state)
}, 1000)

export const getFontSize = async () => (await getData<number>(fontSizeKey)) ?? 1
export const saveFontSize = async (size: number) => {
  await saveData(fontSizeKey, size)
}

export const getUserTheme = async () => (await getData<LX.Theme[]>(themeKey)) ?? []
export const saveUserTheme = async (themes: LX.Theme[]) => {
  await saveData(themeKey, themes)
}

const initPosition = async () => {
  listPosition ??= (await getData(listScrollPositionKey)) ?? {}
}
export const getListPosition = async (id: string): Promise<number> => {
  await initPosition()
  return listPosition[id] ?? 0
}
export const saveListPosition = async (id: string, position?: number) => {
  await initPosition()
  listPosition[id] = position ?? 0
  saveListPositionThrottle()
}
export const removeListPosition = async (id: string) => {
  await initPosition()
  delete listPosition[id]
  saveListPositionThrottle()
}
export const overwriteListPosition = async (ids: string[]) => {
  await initPosition()
  const removedIds = []
  for (const id of Object.keys(listPosition)) {
    if (ids.includes(id)) continue
    removedIds.push(id)
  }
  for (const id of removedIds) delete listPosition[id]
  saveListPositionThrottle()
}

const saveListPrevSelectIdThrottle = throttle(() => {
  void saveData(listPrevSelectIdKey, listPrevSelectId)
}, 200)
export const getListPrevSelectId = async () => {
  listPrevSelectId ??= (await getData(listPrevSelectIdKey)) ?? LIST_IDS.DEFAULT
  return listPrevSelectId || LIST_IDS.DEFAULT
}
export const saveListPrevSelectId = (id: string) => {
  listPrevSelectId = id
  saveListPrevSelectIdThrottle()
}

const saveListUpdateInfoThrottle = throttle(() => {
  void saveData(listUpdateInfoKey, listUpdateInfo)
}, 1000)

const initListUpdateInfo = async () => {
  listUpdateInfo ??= (await getData(listUpdateInfoKey)) ?? {}
}
export const getListUpdateInfo = async () => {
  await initListUpdateInfo()
  return listUpdateInfo
}
export const saveListUpdateInfo = async (info: LX.List.ListUpdateInfo) => {
  await initListUpdateInfo()
  listUpdateInfo = info
  saveListUpdateInfoThrottle()
}
export const setListAutoUpdate = async (id: string, enable: boolean) => {
  await initListUpdateInfo()
  const targetInfo = listUpdateInfo[id] ?? { updateTime: 0, isAutoUpdate: false }
  targetInfo.isAutoUpdate = enable
  listUpdateInfo[id] = targetInfo
  saveListUpdateInfoThrottle()
}
// export const setListUpdateInfo = (id, { updateTime, isAutoUpdate }) => {
//   listUpdateInfo[id] = { updateTime, isAutoUpdate }
//   saveListUpdateInfo()
// }
export const removeListUpdateInfo = async (id: string) => {
  await initListUpdateInfo()
  delete listUpdateInfo[id]
  saveListUpdateInfoThrottle()
}
export const overwriteListUpdateInfo = async (ids: string[]) => {
  await initListUpdateInfo()
  const removedIds = []
  for (const id of Object.keys(listUpdateInfo)) {
    if (ids.includes(id)) continue
    removedIds.push(id)
  }
  for (const id of removedIds) delete listUpdateInfo[id]
  saveListUpdateInfoThrottle()
}

let ignoreVersion: string | null
export const saveIgnoreVersion = (version: string | null) => {
  ignoreVersion = version
  if (version == null) {
    void removeData(ignoreVersionKey)
  } else {
    void saveData(ignoreVersionKey, version)
  }
}
export const getIgnoreVersion = async () => {
  if (ignoreVersion === undefined)
    ignoreVersion = (await getData<string | null>(ignoreVersionKey)) ?? null
  return ignoreVersion
}

let ignoreVersionFailTipTime: number | null
export const saveIgnoreVersionFailTipTime = (time: number | null) => {
  ignoreVersionFailTipTime = time
  if (time == null) {
    void removeData(ignoreVersionFailTipTimeKey)
  } else {
    void saveData(ignoreVersionFailTipTimeKey, time)
  }
}
export const getIgnoreVersionFailTipTime = async () => {
  if (ignoreVersionFailTipTime === undefined)
    ignoreVersionFailTipTime = await getData<number | null>(ignoreVersionFailTipTimeKey)
  return ignoreVersionFailTipTime ?? 0
}

let localAnnouncementId: string | null | undefined
export const saveLocalAnnouncementId = (id: string | null) => {
  localAnnouncementId = id
  if (id == null) {
    void removeData(localAnnouncementIdKey)
  } else {
    void saveData(localAnnouncementIdKey, id)
  }
}
export const getLocalAnnouncementId = async () => {
  if (localAnnouncementId === undefined)
    localAnnouncementId = (await getData<string | null>(localAnnouncementIdKey)) ?? null
  return localAnnouncementId
}

let openStoragePath: string | null = ''
export const saveOpenStoragePath = async (path: string) => {
  if (path) {
    openStoragePath = path
    await saveData(openStoragePathPrefix, path)
  } else {
    if (!openStoragePath) return
    openStoragePath = null
    await removeData(openStoragePathPrefix)
  }
}
export const getOpenStoragePath = async () => {
  if (openStoragePath === '') {
    openStoragePath = await getData<string | null>(openStoragePathPrefix)
  }
  return openStoragePath
}

export const getSearchSetting = async () => {
  searchSetting ??= (await getData(searchSettingKey)) ?? { ...DEFAULT_SETTING.search }
  return { ...searchSetting }
}
export const saveSearchSetting = async (setting: Partial<(typeof DEFAULT_SETTING)['search']>) => {
  if (!searchSetting) await getSearchSetting()
  let requiredSave = false
  if (setting.source && searchSetting.source != setting.source) requiredSave = true
  if (setting.type && searchSetting.type != setting.type) requiredSave = true
  if (setting.temp_source && searchSetting.temp_source != setting.temp_source) requiredSave = true

  if (!requiredSave) return
  searchSetting = Object.assign(searchSetting, setting)
  saveSearchSettingThrottle()
}

export const getSearchHistory = async () => {
  searchHistoryList ??= (await getData(searchHistoryListKey)) ?? []
  return [...searchHistoryList]
}
export const saveSearchHistory = async (historyList: typeof searchHistoryList) => {
  // if (!searchHistoryList) await getSearchHistory()
  searchHistoryList = historyList
  saveSearchHistoryThrottle()
}

export const getSongListSetting = async () => {
  songListSetting ??= (await getData(songListSettingKey)) ?? { ...DEFAULT_SETTING.songList }
  return { ...songListSetting }
}
export const saveSongListSetting = async (
  setting: Partial<(typeof DEFAULT_SETTING)['songList']>
) => {
  if (!songListSetting) await getSongListSetting()
  songListSetting = Object.assign(songListSetting, setting)
  saveSongListSettingThrottle()
}

export const getLeaderboardSetting = async () => {
  leaderboardSetting ??= (await getData(leaderboardSettingKey)) ?? {
    ...DEFAULT_SETTING.leaderboard,
  }
  return { ...leaderboardSetting }
}
export const saveLeaderboardSetting = async (
  setting: Partial<(typeof DEFAULT_SETTING)['leaderboard']>
) => {
  if (!leaderboardSetting) await getLeaderboardSetting()
  leaderboardSetting = Object.assign(leaderboardSetting, setting)
  saveLeaderboardSettingThrottle()
}

export const getViewPrevState = async () => {
  return (
    (await getData<{ id: NAV_ID_Type }>(viewPrevStateKey)) ?? { ...DEFAULT_SETTING.viewPrevState }
  )
}
export const saveViewPrevState = (state: { id: NAV_ID_Type }) => {
  saveViewPrevStateThrottle(state)
}

const idFixRxp = /\.0$/
/**
 * Get user lists
 */
export const getUserLists = async (): Promise<LX.List.UserListInfo[]> => {
  const list = (await getData<LX.List.UserListInfo[]>(userListKey)) ?? []
  for (const info of list) {
    if (info.sourceListId?.endsWith?.('.0')) {
      info.sourceListId = info.sourceListId.replace(idFixRxp, '')
    }
    info.origin =
      info.origin === 'created' || (!info.origin && !info.source && !info.sourceListId)
        ? 'created'
        : 'collected'
  }
  return list
}

/**
 * Save songs in list
 * @param listInfo
 */
export const saveUserList = async (listInfo: LX.List.UserListInfo[]) => {
  await saveData(userListKey, listInfo)
}

/**
 * Get songs in list
 * @param listId List id
 * @returns
 */
export const getListMusics = async (listId: string): Promise<LX.Music.MusicInfo[]> => {
  const list = await getData<LX.Music.MusicInfo[]>(listPrefix + listId)
  return list ?? []
}

/**
 * Save songs in list
 * @param listData List data
 */
export const saveListMusics = async (
  listData: Array<{ id: string; musics: LX.Music.MusicInfo[] }>
) => {
  if (listData.length > 1) {
    await saveDataMultiple(listData.map((list) => [listPrefix + list.id, list.musics]))
  } else {
    const list = listData[0]
    await saveData(listPrefix + list.id, list.musics)
  }
}

/**
 * Remove song list
 * @param ids
 */
export const removeListMusics = async (ids: string[]): Promise<void> => {
  if (ids.length > 1) {
    await removeDataMultiple(
      ids.map((id) => {
        // delete global.lx.listScrollPosition[id]
        // delete global.lx.listSort[id]
        return listPrefix + id
      })
    )
  } else {
    await removeData(listPrefix + ids[0])
  }
  // await saveData(listSortPrefix, global.lx.listSort)
  // delaySaveListScrollPosition(global.lx.listScrollPosition)
}

const musicUrlQualities = [
  '128k',
  '320k',
  'flac',
  'hires',
  'atmos',
  'atmos_plus',
  'master',
] as const

export const hasMusicUrlByMusic = async (musicInfo: LX.Music.MusicInfo) => {
  const keys = musicUrlQualities.map(
    (quality) => `${storageDataPrefix.musicUrl}${musicInfo.id}_${quality}`
  )
  const values = await getDataMultiple(keys)
  return values.some(([, url]) => typeof url === 'string' && url.length > 0)
}

export const clearMusicUrlByMusic = async (musicInfo: LX.Music.MusicInfo) => {
  const keys = musicUrlQualities.map(
    (quality) => `${storageDataPrefix.musicUrl}${musicInfo.id}_${quality}`
  )
  await removeDataMultiple(keys)
}

export const getMusicUrl = async (musicInfo: LX.Music.MusicInfo, type: LX.Quality) =>
  getData<string>(`${storageDataPrefix.musicUrl}${musicInfo.id}_${type}`).then((url) => url ?? '')
export const saveMusicUrl = async (
  musicInfo: LX.Music.MusicInfo,
  type: LX.Quality,
  url: string
) => {
  if (!url) return
  saveData(`${storageDataPrefix.musicUrl}${musicInfo.id}_${type}`, url)
}
export const invalidateMusicUrl = async (musicInfo: LX.Music.MusicInfo, type: LX.Quality) => {
  // ⚠️ 这里必须 await —— 它与紧随其后的读取（`getStoreMusicUrl`）构成一对「写后读」。
  // `saveData` 内部还有 `await AsyncStorage.getItem` + `multiSet`，不 await 就等于在写盘
  // 完成前先返回，于是紧接着的读取会读回那条刚被宣告失效的旧 URL，
  // 「探活失败 → 清除过期缓存 → 重新请求」这条自愈链从中间断开：
  // 重新请求拿到的仍是同一条过期 URL（连签名秒级都相同），播放器验证 403，
  // 最终被降质到下一档（表现为「重新申请却变成 SQ」）。
  await saveData(`${storageDataPrefix.musicUrl}${musicInfo.id}_${type}`, '')
}
export const clearMusicUrl = async (keys?: string[]) => {
  if (!keys) keys = (await getAllKeys()).filter((key) => key.startsWith(storageDataPrefix.musicUrl))
  await removeDataMultiple(keys)
}

export const getLyric = async (musicInfo: LX.Music.MusicInfo) =>
  getData<LX.Music.LyricInfo>(`${storageDataPrefix.lyric}${musicInfo.id}`).then(
    (lrcInfo) => lrcInfo ?? { lyric: '' }
  )
export const saveLyric = async (musicInfo: LX.Music.MusicInfo, lyricInfo: LX.Music.LyricInfo) =>
  saveData(`${storageDataPrefix.lyric}${musicInfo.id}`, lyricInfo)
export const clearLyric = async (keys?: string[]) => {
  if (!keys) keys = (await getAllKeys()).filter((key) => key.startsWith(storageDataPrefix.lyric))
  await removeDataMultiple(keys)
}
export const saveEditedLyric = async (
  musicInfo: LX.Music.MusicInfo,
  lyricInfo: LX.Music.LyricInfo
) => saveData(`${storageDataPrefix.lyric}${musicInfo.id}_edited`, lyricInfo)
export const clearEditedLyric = async () => {
  let keys = (await getAllKeys()).filter(
    (key) => key.startsWith(storageDataPrefix.lyric) && key.endsWith('_edited')
  )
  await removeDataMultiple(keys)
}
export const getPlayerLyric = async (
  musicInfo: LX.Music.MusicInfo
): Promise<LX.Player.LyricInfo> => {
  return getDataMultiple([
    `${storageDataPrefix.lyric}${musicInfo.id}`,
    `${storageDataPrefix.lyric}${musicInfo.id}_edited`,
  ]).then(([lrcInfo, lrcInfo_edited]) => {
    const lyricInfo: LX.Music.LyricInfo = (lrcInfo_edited[1] as LX.Music.LyricInfo | null) ?? {
      lyric: '',
    }
    let rawLyricInfo: LX.Music.LyricInfo = (lrcInfo[1] as LX.Music.LyricInfo | null) ?? {
      lyric: '',
    }
    return lyricInfo.lyric
      ? {
          ...lyricInfo,
          rawlrcInfo: rawLyricInfo,
        }
      : {
          ...rawLyricInfo,
          rawlrcInfo: rawLyricInfo,
        }
  })
}

export const getOtherSource = async (id: string) =>
  getData<LX.Music.MusicInfoOnline[]>(`${storageDataPrefix.musicOtherSource}${id}`).then(
    (url) => url ?? []
  )
export const saveOtherSource = async (id: string, sourceInfo: LX.Music.MusicInfoOnline[]) =>
  saveData(`${storageDataPrefix.musicOtherSource}${id}`, sourceInfo)
export const clearOtherSource = async (keys?: string[]) => {
  if (!keys)
    keys = (await getAllKeys()).filter((key) => key.startsWith(storageDataPrefix.musicOtherSource))
  await removeDataMultiple(keys)
}

/**
 * Get dislike list rules
 * @returns Dislike list rules
 */
export const getDislikeListRules = async () => {
  return (await getData<string>(dislikeListPrefix)) ?? ''
}
/**
 * Save list rules
 * @param rules Rules info
 */
export const saveDislikeListRules = async (rules: string) => {
  await saveData(dislikeListPrefix, rules)
}

// export const clearMusicUrlAndLyric = async() => {
//   let keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.musicUrl) || key.startsWith(storageDataPrefix.lyric))
//   await removeDataMultiple(keys)
// }

export const getMetaCache = async () => {
  const keys = await getAllKeys()
  const info = {
    otherSourceKeys: [] as string[],
    // musicUrlKeys: [] as string[],
    lyricKeys: [] as string[],
  }

  for (const key of keys) {
    if (key.startsWith(storageDataPrefix.musicOtherSource)) info.otherSourceKeys.push(key)
    else if (key.startsWith(storageDataPrefix.lyric)) info.lyricKeys.push(key)
  }

  return info
}

export const savePlayInfo = async (playInfo: LX.Player.SavedPlayInfo) => {
  return saveData(playInfoStorageKey, playInfo)
}
export const getPlayInfo = async () => {
  return getData<LX.Player.SavedPlayInfo | null>(playInfoStorageKey)
}

export const savePlayHistory = async (history: LX.Player.PlayHistoryItem[]) => {
  return saveData(playHistoryStorageKey, history)
}

export const getPlayHistory = async () => {
  return getData<LX.Player.PlayHistoryItem[] | null>(playHistoryStorageKey).then(
    (history) => history ?? []
  )
}

export const savePlayStats = async (list: LX.Player.PlayStatsItem[]) => {
  return saveData(playStatsStorageKey, list)
}

export const getPlayStats = async () => {
  return getData<LX.Player.PlayStatsItem[] | null>(playStatsStorageKey).then((list) => list ?? [])
}

let selectedManagedFolder: string | null = ''
export const setSelectedManagedFolder = async (uri: string) => {
  selectedManagedFolder = uri
  return saveData(selectedManagedFolderPrefix, uri)
}
export const getSelectedManagedFolder = async () => {
  if (selectedManagedFolder != '') return selectedManagedFolder
  let uri = await getData<string>(selectedManagedFolderPrefix)
  if (selectedManagedFolder != uri) selectedManagedFolder = uri
  return selectedManagedFolder
}

export const getSyncAuthKey = async (serverId: string) => {
  const keys = await getData<Record<string, LX.Sync.KeyInfo>>(syncAuthKeyPrefix)
  if (!keys) return null
  return keys[serverId] ?? null
}
export const setSyncAuthKey = async (serverId: string, info: LX.Sync.KeyInfo) => {
  let keys = (await getData<Record<string, LX.Sync.KeyInfo>>(syncAuthKeyPrefix)) ?? {}
  keys[serverId] = info
  await saveData(syncAuthKeyPrefix, keys)
}

let syncHostInfo: string
export const getSyncHost = async () => {
  if (syncHostInfo === undefined) {
    syncHostInfo = (await getData(syncHostPrefix)) ?? ''

    if (typeof syncHostInfo == 'object') syncHostInfo = ''
  }
  return syncHostInfo
}
export const setSyncHost = async (host: string) => {
  // let hostInfo = await getData(syncHostPrefix) || {}
  // hostInfo.host = host
  // hostInfo.port = port
  syncHostInfo = host
  await saveData(syncHostPrefix, syncHostInfo)
}
let syncHostHistory: string[]
export const getSyncHostHistory = async () => {
  if (syncHostHistory === undefined) {
    syncHostHistory = (await getData(syncHostHistoryPrefix)) ?? []

    if (syncHostHistory.length && typeof syncHostHistory[0] !== 'string') syncHostHistory = []
  }
  return syncHostHistory
}
export const addSyncHostHistory = async (host: string) => {
  let syncHostHistory = await getSyncHostHistory()
  if (syncHostHistory.some((h) => h == host)) return
  syncHostHistory.unshift(host)
  if (syncHostHistory.length > 20) syncHostHistory = syncHostHistory.slice(0, 20)
  await saveData(syncHostHistoryPrefix, syncHostHistory)
}
export const removeSyncHostHistory = async (index: number) => {
  syncHostHistory.splice(index, 1)
  await saveData(syncHostHistoryPrefix, syncHostHistory)
}

let userApis: LX.UserApi.UserApiInfo[] = []
export const getUserApiList = async (): Promise<LX.UserApi.UserApiInfo[]> => {
  userApis = (await getData<LX.UserApi.UserApiInfo[]>(userApiPrefix)) ?? []
  let updated = false
  for (const info of userApis) {
    if ((info as LX.UserApi.UserApiInfo & { script?: string }).script != null) {
      delete (info as LX.UserApi.UserApiInfo & { script?: string }).script
      updated = true
    }
  }
  if (updated) void saveData(userApiPrefix, userApis)
  return [...userApis]
}
export const getUserApiScript = async (id: string): Promise<string> => {
  const script = (await getData<string>(`${userApiPrefix}${id}`)) ?? ''
  return script
}

const INFO_NAMES = {
  name: 24,
  description: 36,
  author: 56,
  homepage: 1024,
  version: 36,
} as const
type INFO_NAMES_Type = typeof INFO_NAMES
const matchInfo = (scriptInfo: string) => {
  const infoArr = scriptInfo.split(/\r?\n/)
  const rxp = /^\s?\*\s?@(\w+)\s(.+)$/
  const infos: Partial<Record<keyof typeof INFO_NAMES, string>> = {}
  for (const info of infoArr) {
    const result = rxp.exec(info)
    if (!result) continue
    const key = result[1] as keyof typeof INFO_NAMES
    if (INFO_NAMES[key] == null) continue
    infos[key] = result[2].trim()
  }

  for (const [key, len] of Object.entries(INFO_NAMES) as Array<
    { [K in keyof INFO_NAMES_Type]: [K, INFO_NAMES_Type[K]] }[keyof INFO_NAMES_Type]
  >) {
    infos[key] ||= ''
    if (infos[key] == null) infos[key] = ''
    else if (infos[key].length > len) infos[key] = infos[key].substring(0, len) + '...'
  }

  return infos as Record<keyof typeof INFO_NAMES, string>
}
export const addUserApi = async (script: string): Promise<LX.UserApi.UserApiInfo> => {
  const result = /^\/\*[\S|\s]+?\*\//.exec(script)
  if (!result) throw new Error(global.i18n.t('user_api_add_failed_tip'))

  let scriptInfo = matchInfo(result[0])

  scriptInfo.name ||= `user_api_${new Date().toLocaleString()}`
  const apiInfo: LX.UserApi.UserApiInfo = {
    id: `user_api_${Math.random().toString().substring(2, 5)}_${Date.now()}`,
    ...scriptInfo,

    allowShowUpdateAlert: true,
  }
  userApis.push(apiInfo)
  await saveDataMultiple([
    [userApiPrefix, userApis],
    [`${userApiPrefix}${apiInfo.id}`, script],
  ])
  return apiInfo
}
export const removeUserApi = async (ids: string[]) => {
  if (!userApis) return []
  const _ids: string[] = []
  for (let index = userApis.length - 1; index > -1; index--) {
    if (ids.includes(userApis[index].id)) {
      _ids.push(`${userApiPrefix}${userApis[index].id}`)
      userApis.splice(index, 1)
      ids.splice(index, 1)
    }
  }
  await saveData(userApiPrefix, userApis)
  if (_ids.length) await removeDataMultiple(_ids)
  return [...userApis]
}
export const setUserApiAllowShowUpdateAlert = async (id: string, enable: boolean) => {
  const targetApi = userApis?.find((api) => api.id == id)
  if (!targetApi) return
  targetApi.allowShowUpdateAlert = enable
  await saveData(userApiPrefix, userApis)
}
export const setUserApiIgnoredUpdate = async (id: string, signature: string | null) => {
  const targetApi = userApis?.find((api) => api.id == id)
  if (!targetApi) return
  targetApi.ignoredUpdateSignature = signature || undefined
  await saveData(userApiPrefix, userApis)
}

export const setUserApiList = async (list: LX.UserApi.UserApiInfo[]) => {
  userApis = [...list]
  await saveData(userApiPrefix, userApis)
  return [...userApis]
}

export const getLastSelectQuality = async (): Promise<LX.Quality> => {
  return (await getData<LX.Quality>(lastSelectQualityKey)) ?? '128k'
}
export const saveLastSelectQuality = async (quality: LX.Quality) => {
  await saveData(lastSelectQualityKey, quality)
}

export const getWyUidCache = async (
  hashedCookie: string
): Promise<{ uid: string; vipType: number } | null> => {
  const data = await getData<string | { uid: string; vipType: number }>(
    wyUidCachePrefix + hashedCookie
  )
  if (typeof data === 'string') return { uid: data, vipType: 0 }
  return data
}
export const saveWyUidCache = async (hashedCookie: string, uid: string, vipType: number) => {
  await saveData(wyUidCachePrefix + hashedCookie, { uid, vipType })
}

const similarSongsCacheKey = storageDataPrefix.similarSongsCache
export interface DailyRecCacheItem {
  dailySong: LX.Music.MusicInfoOnline
  similarSongs: LX.Music.MusicInfoOnline[]
  fetchStatus: 'pending' | 'fetched' | 'failed'
}
export interface DailyRecCache {
  dailyRecId: string
  items: DailyRecCacheItem[]
}

export const getDailyRecCache = async (): Promise<DailyRecCache | null> => {
  return getData<DailyRecCache>(similarSongsCacheKey)
}

export const saveDailyRecCache = async (cache: DailyRecCache) => {
  await saveData(similarSongsCacheKey, cache)
}

export const clearDailyRecCache = async () => {
  await removeData(similarSongsCacheKey)
}

const playlistTypeKey = storageDataPrefix.playlistType
let playlistType: 'local' | 'wy' | 'tx'

export const getPlaylistType = async (): Promise<string> => {
  playlistType ??= (await getData<'local' | 'wy' | 'tx'>(playlistTypeKey)) ?? 'local'
  return playlistType
}
export const savePlaylistType = async (type: 'local' | 'wy' | 'tx') => {
  playlistType = type
  await saveData(playlistTypeKey, type)
}
