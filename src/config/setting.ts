import {
  SIDEBAR_NAV_IDS,
  storageDataPrefix,
  storageDataPrefixOld,
  type NAV_ID_Type,
} from '@/config/constant'
import defaultSetting from '@/config/defaultSetting'
import { getData, removeData, saveData } from '@/plugins/storage'
import { BG_TUNE_REV, cloneOriginalTune, normalizeBgTune } from '@/core/bgTune'
import migrateSetting from './migrateSetting'
import settingState from '@/store/setting/state'
import { migrateMetaData, migrateListData } from './migrate'
import { exitApp, tipDialog } from '@/utils/tools'
import { compareVer } from '@/utils'
import { normalizeWyCookie } from '@/utils/cookie'

const primitiveType = ['string', 'boolean', 'number']
const checkPrimitiveType = (val: any): boolean => val === null || primitiveType.includes(typeof val)

const arraysEqual = (a: any[], b: any[]): boolean => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

const DEEP_KEYS = [
  'common.navStatus',
  'common.navOrder',
  'common.sectionExpandedStatus',
  'player.failureStrategy',
  'common.localMusic.scanFolders',
  'common.localMusic.blockFolders',
  'common.apiSourceBySource',
  'player.playQualityBySource',
  'player.relayBySource',
  'download.qualityBySource',
  'playDetail.profiles',
  'playDetail.bgTune',
  'online.platformVisibility',
  'localRec.favorites',
  'localRec.dislikes',
  'localRec.artistWeights',
  'localRec.dailyCache',
  'localRec.pageLayout',
  'sync.webdav.cookieIntents',
  'sync.webdav.ignoredSettings',
  'sync.webdav.ignoredSettingRevisions',
]

const mergeSetting = (
  originSetting: LX.AppSetting,
  targetSetting?: Partial<LX.AppSetting> | null
): {
  setting: LX.AppSetting
  updatedSettingKeys: Array<keyof LX.AppSetting>
  updatedSetting: Partial<LX.AppSetting>
} => {
  let originSettingCopy: LX.AppSetting = { ...originSetting }
  const updatedSettingKeys: Array<keyof LX.AppSetting> = []
  const updatedSetting: Partial<LX.AppSetting> = {}

  if (targetSetting) {
    const targetSettingKeys = Object.keys(targetSetting).filter(key =>
      !['sync.webdav.autoSyncFrequency', 'sync.webdav.lastAutoSyncDay', 'sync.webdav.lastAutoSyncWeek'].includes(key))

    const processKey = (key: keyof LX.AppSetting) => {
      const rawValue = targetSetting[key]
      const targetValue: any =
        key === 'common.wy_cookie' && typeof rawValue === 'string'
          ? normalizeWyCookie(rawValue)
          : rawValue
      const isPrimitive = checkPrimitiveType(targetValue)
      let shouldSkip = false

      if (!isPrimitive && !DEEP_KEYS.includes(key as string)) {
        shouldSkip = true
      } else if (DEEP_KEYS.includes(key as string)) {
        if (Array.isArray(targetValue) && Array.isArray(originSettingCopy[key])) {
          if (arraysEqual(targetValue, originSettingCopy[key])) shouldSkip = true
        } else if (
          typeof targetValue === 'object' &&
          typeof originSettingCopy[key] === 'object' &&
          targetValue !== null &&
          originSettingCopy[key] !== null
        ) {
          if (JSON.stringify(targetValue) === JSON.stringify(originSettingCopy[key]))
            shouldSkip = true
        } else if (targetValue == originSettingCopy[key]) {
          shouldSkip = true
        }
      } else if (targetValue == originSettingCopy[key]) {
        shouldSkip = true
      }

      if (!shouldSkip) {
        updatedSettingKeys.push(key)
        updatedSetting[key] = targetValue
        // @ts-expect-error
        originSettingCopy[key] = targetValue
      }
    }

    for (const key of targetSettingKeys as Array<keyof LX.AppSetting>) {
      processKey(key)
    }
  }

  const currentOrder = originSettingCopy['common.navOrder'] as NAV_ID_Type[] | undefined
  const allowedIds: Partial<Record<NAV_ID_Type, true>> = Object.fromEntries(
    SIDEBAR_NAV_IDS.map((id) => [id, true])
  )
  const sanitizedOrder = (currentOrder || []).filter(
    (id, index, order) => allowedIds[id] && order.indexOf(id) === index
  )
  for (const id of SIDEBAR_NAV_IDS) {
    if (!sanitizedOrder.includes(id)) sanitizedOrder.push(id)
  }
  if (!currentOrder || !arraysEqual(currentOrder, sanitizedOrder)) {
    originSettingCopy['common.navOrder'] = sanitizedOrder
    updatedSettingKeys.push('common.navOrder')
    updatedSetting['common.navOrder'] = sanitizedOrder
  }

  const obsoleteGroupKeys = [
    'common.navGroupExpanded',
    'common.navGroupEnabled',
    'common.navGroupOrder',
    'common.navFlatOrder',
    'common.navGroupVisible',
  ]
  const settingRecord = originSettingCopy as unknown as Record<string, unknown>
  for (const key of obsoleteGroupKeys) delete settingRecord[key]
  delete settingRecord['list.isShowInterval']
  delete settingRecord['list.isClickPlayList']
  if (!originSettingCopy['common.showExitBtn']) {
    originSettingCopy['common.showExitBtn'] = true
    updatedSettingKeys.push('common.showExitBtn')
    updatedSetting['common.showExitBtn'] = true
  }
  delete settingRecord['theme.mylistDynamicBg']
  delete settingRecord['theme.sidebarDynamicBg']
  delete settingRecord['theme.sidebarFollowCustomTheme']
  delete settingRecord['theme.sidebarFollowGlobal']
  const legacyHiddenPlatforms = settingRecord['home.hiddenOnlinePlatforms']
  if (Array.isArray(legacyHiddenPlatforms) && legacyHiddenPlatforms.length) {
    const visibility = {
      ...((originSettingCopy['online.platformVisibility'] ?? {}) as Record<
        string,
        Record<string, boolean>
      >),
    }
    for (const id of legacyHiddenPlatforms) {
      const key = String(id)
      visibility[key] = { ...(visibility[key] ?? {}), home: false }
    }
    originSettingCopy['online.platformVisibility'] = visibility as LX.OnlinePlatformVisibility
    updatedSettingKeys.push('online.platformVisibility')
    updatedSetting['online.platformVisibility'] = originSettingCopy['online.platformVisibility']
  }
  delete settingRecord['home.hiddenOnlinePlatforms']

  const currentStatus = originSettingCopy['common.navStatus'] as Record<string, boolean> | undefined
  if (currentStatus) {
    const sanitizedStatus = Object.fromEntries(
      Object.entries(currentStatus).filter(
        ([id]) => id === 'visualizer' || allowedIds[id as NAV_ID_Type]
      )
    )
    for (const [id, visible] of Object.entries(defaultSetting['common.navStatus'])) {
      if (!(id in sanitizedStatus)) sanitizedStatus[id] = visible
    }
    if (JSON.stringify(currentStatus) !== JSON.stringify(sanitizedStatus)) {
      originSettingCopy['common.navStatus'] = sanitizedStatus
      updatedSettingKeys.push('common.navStatus')
      updatedSetting['common.navStatus'] = sanitizedStatus
    }
  }

  const bgMaskStyle = originSettingCopy['playDetail.bgMaskStyle']
  if (bgMaskStyle !== undefined && bgMaskStyle !== 'original' && bgMaskStyle !== 'tint') {
    const next = bgMaskStyle === 'tintBlur' ? 'tint' : 'original'
    originSettingCopy['playDetail.bgMaskStyle'] = next
    updatedSettingKeys.push('playDetail.bgMaskStyle')
    updatedSetting['playDetail.bgMaskStyle'] = next
  }

  const bgTune = originSettingCopy['playDetail.bgTune']
  if (bgTune !== undefined) {
    const normalizedBgTune = normalizeBgTune(bgTune)
    if (JSON.stringify(normalizedBgTune) !== JSON.stringify(bgTune)) {
      originSettingCopy['playDetail.bgTune'] = normalizedBgTune
      updatedSettingKeys.push('playDetail.bgTune')
      updatedSetting['playDetail.bgTune'] = normalizedBgTune
    }
  }

  const homeFeedSource = originSettingCopy['common.homeFeedSource']
  if (!(['wy', 'tx', 'kg', 'kw', 'mg'] as const).includes(homeFeedSource)) {
    const next = defaultSetting['common.homeFeedSource']
    originSettingCopy['common.homeFeedSource'] = next
    updatedSettingKeys.push('common.homeFeedSource')
    updatedSetting['common.homeFeedSource'] = next
  }

  const myPageSource = originSettingCopy['common.myPageSource']
  if (!(['local', 'wy', 'tx', 'kg'] as const).includes(myPageSource)) {
    const next = defaultSetting['common.myPageSource']
    originSettingCopy['common.myPageSource'] = next
    updatedSettingKeys.push('common.myPageSource')
    updatedSetting['common.myPageSource'] = next
  }

  return {
    setting: originSettingCopy,
    updatedSettingKeys,
    updatedSetting,
  }
}
export const updateSetting = (setting?: Partial<LX.AppSetting> | null, isInit: boolean = false) => {
  let originSetting: LX.AppSetting
  if (isInit) {
    originSetting = { ...defaultSetting }
  } else originSetting = settingState.setting

  const result = mergeSetting(originSetting, setting)

  result.setting.version = defaultSetting.version

  return result
}

export const initSetting = async () => {
  let setting: Partial<LX.AppSetting> | null = await getData(storageDataPrefix.setting)

  // try migrate setting before v1
  if (!setting) {
    const config = await getData<{ setting?: any }>(storageDataPrefixOld.setting)
    if (config != null) {
      setting = migrateSetting(config)
      try {
        await migrateListData()
        await migrateMetaData()
      } catch (err: any) {
        void tipDialog({
          title: '数据迁移失败 (Failed to migrate data)',
          message: `请截图并在 GitHub 反馈。为了防止数据丢失，应用将停止运行。错误信息：\n${(err.stack ?? err.message) as string}`,
          btnText: 'Exit',
          bgClose: false,
        }).then(() => {
          exitApp()
        })
        throw err
      }
      await removeData(storageDataPrefixOld.setting)
    }
  }

  if (setting && setting['playDetail.bgTuneRev'] !== BG_TUNE_REV) {
    setting['playDetail.bgTune'] = cloneOriginalTune()
    setting['playDetail.bgTuneRev'] = BG_TUNE_REV
  }

  if (setting && setting.version === '2.1') {
    const restoreOpacity = (value: unknown): number | undefined =>
      typeof value === 'number' && Number.isFinite(value)
        ? Math.min(100, Math.max(0, Math.round(value * 5)))
        : undefined

    const globalOpacity = restoreOpacity(setting['theme.picOpacity'])
    if (globalOpacity !== undefined) setting['theme.picOpacity'] = globalOpacity
  }

  if (
    setting &&
    compareVer((setting.version as string) ?? '', '2.3') < 0 &&
    setting['theme.bottomPlayerBgOpacity'] === 55
  ) {
    setting['theme.bottomPlayerBgOpacity'] = 95
  }

  if (setting && compareVer((setting.version as string) ?? '', '2.4') < 0) {
    if (setting['playDetail.vertical.style.lrcFontSize'] === 200) {
      setting['playDetail.vertical.style.lrcFontSize'] = 250
    }
    if (setting['playDetail.style.coverSize'] === 140) {
      setting['playDetail.style.coverSize'] = 150
    }

    const profiles = setting['playDetail.profiles'] as LX.PlayDetailProfiles | undefined
    const portraitProfile = profiles?.v2_portrait
    if (profiles && portraitProfile && typeof portraitProfile === 'object') {
      const nextPortrait = { ...portraitProfile }
      let changed = false
      if (nextPortrait.lrcFontSize === 200) {
        nextPortrait.lrcFontSize = 250
        changed = true
      }
      if (nextPortrait.coverSize === 100) {
        nextPortrait.coverSize = 150
        changed = true
      }
      if (changed) setting['playDetail.profiles'] = { ...profiles, v2_portrait: nextPortrait }
    }
  }

  if (
    setting &&
    compareVer((setting.version as string) ?? '', '2.5') < 0 &&
    setting['theme.id'] === 'mid_autumn'
  ) {
    setting['theme.id'] = 'ming'
  }

  if (setting && compareVer((setting.version as string) ?? '', '2.6') < 0) {
    setting['theme.dynamicBg'] = true
    if (setting['theme.dynamicBgGlobal'] !== true) setting['theme.dynamicBgGlobal'] = false
  }

  if (setting && compareVer((setting.version as string) ?? '', '2.8') < 0) {
    setting['list.isShowAlbumName'] = false
  }

  if (
    setting &&
    typeof setting['theme.picOpacity'] === 'number' &&
    setting['theme.picOpacity'] < 30
  ) {
    setting['theme.picOpacity'] = 30
  }

  if (setting && compareVer((setting.version as string) ?? '', '2.10') < 0) {
    setting['player.liquidGlassEnabled'] = true
  }

  if (setting && compareVer((setting.version as string) ?? '', '2.11') < 0) {
    const themeId = setting['theme.id'] as string | undefined
    if (themeId === 'ming' || themeId === 'mid_autumn' || themeId === 'green') {
      setting['theme.id'] = 'editorial'
    }
  }

  if (setting && typeof setting['playDetail.style.newUI'] === 'boolean') {
    setting['playDetail.style.newUI'] = setting['playDetail.style.newUI'] ? 'v3' : 'v1'
    if (setting['playDetail.style.newUI'] === 'v3') setting['playDetail.bgDynamic'] = true
  }

  if (
    setting &&
    compareVer((setting.version as string) ?? '', '2.12') < 0 &&
    setting['theme.blur'] === 5
  ) {
    setting['theme.blur'] = 20
  }

  if (setting && compareVer((setting.version as string) ?? '', '2.13') < 0) {
    const legacyClickAction = (setting as Record<string, unknown>)['list.isClickPlayList']
    const clickAction = typeof legacyClickAction === 'boolean' ? legacyClickAction : true
    setting['list.isClickPlaylistAdd'] = clickAction
    setting['list.isClickLeaderboardAdd'] = clickAction
    setting['list.isClickSearchAdd'] = clickAction
  }

  /*
    Liquid glass (the dock player's glass layer) is a debug-only feature. The debug
    panel switch `debug.showLiquidGlass` is its single master gate: the settings
    section, the runtime effect and the persisted feature flag all follow it.

    2.15 migration: earlier builds shipped `debug.showLiquidGlass: true` by default,
    so every existing device already stored `true` — those users kept seeing the
    glass switches after the feature was pulled. Force it back to hidden once.
  */
  if (setting && compareVer((setting.version as string) ?? '', '2.15') < 0) {
    setting['debug.showLiquidGlass'] = false
  }

  /*
    The effect itself can only be on while the master gate is on. This runs on every
    launch (not just once) because backup import and cloud sync write a whole
    settings object straight back, so a stored `true` can reappear at any time.
    Only a `false` is ever written, which keeps it idempotent.
  */
  if (setting) {
    if (setting['debug.showLiquidGlass'] !== true) {
      setting['player.liquidGlassEnabled'] = false
    }
  }

  if (setting && compareVer((setting.version as string) ?? '', '2.16') < 0) {
    setting['common.autoLandscapeOnCar'] = false
  }

  if (setting) {
    const radius = setting['theme.bottomPlayerBgRadius']
    if (typeof radius === 'number' && (radius < 16 || radius > 32)) {
      setting['theme.bottomPlayerBgRadius'] = Math.min(32, Math.max(16, Math.round(radius)))
    }
    const bgOpacity = setting['theme.bottomPlayerBgOpacity']
    if (typeof bgOpacity === 'number' && (bgOpacity < 30 || bgOpacity > 100)) {
      setting['theme.bottomPlayerBgOpacity'] = Math.min(100, Math.max(30, Math.round(bgOpacity)))
    }
    const searchTipOpacity = setting['theme.searchTipOpacity']
    if (typeof searchTipOpacity === 'number' && (searchTipOpacity < 0 || searchTipOpacity > 100)) {
      setting['theme.searchTipOpacity'] = Math.min(100, Math.max(0, Math.round(searchTipOpacity)))
    }
    if (setting['playDetail.isShowSource'] !== true) setting['playDetail.isShowSource'] = true
    if (setting['playDetail.isShowQuality'] !== true) setting['playDetail.isShowQuality'] = true
    if (setting['playDetail.isShowAlbumName'] !== false) {
      setting['playDetail.isShowAlbumName'] = false
    }
  }

  if (setting) {
    const legacy = setting as Record<string, unknown>
    if (legacy['sync.webdav.autoSyncFrequency'] === 'off') setting['sync.webdav.autoSync'] = false
    if (setting['sync.webdav.syncUserApis'] === undefined) setting['sync.webdav.syncUserApis'] = !!setting['sync.webdav.syncSettings']
    delete legacy['sync.webdav.autoSyncFrequency']
    delete legacy['sync.webdav.lastAutoSyncDay']
    delete legacy['sync.webdav.lastAutoSyncWeek']
  }
  const updatedSetting = updateSetting(setting, true)
  void saveData(storageDataPrefix.setting, updatedSetting.setting)

  void removeData(storageDataPrefix.hotSearchRotation)

  return updatedSetting
}
