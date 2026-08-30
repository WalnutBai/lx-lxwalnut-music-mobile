import { storageDataPrefix, storageDataPrefixOld, type NAV_ID_Type } from '@/config/constant'
import defaultSetting from '@/config/defaultSetting'
import { getData, removeData, saveData } from '@/plugins/storage'
import migrateSetting from './migrateSetting'
import settingState from '@/store/setting/state'
import { migrateMetaData, migrateListData } from './migrate'
import { exitApp, tipDialog } from '@/utils/tools'

const primitiveType = ['string', 'boolean', 'number']
const checkPrimitiveType = (val: any): boolean => val === null || primitiveType.includes(typeof val)

const arraysEqual = (a: any[], b: any[]): boolean => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

const DEEP_KEYS = ['common.navStatus', 'common.navOrder', 'common.sectionExpandedStatus', 'player.failureStrategy', 'search.enabledSources', 'common.navGroupExpanded', 'common.navGroupOrder', 'common.navFlatOrder', 'common.navGroupVisible', 'common.localMusic.scanFolders', 'common.localMusic.blockFolders', 'player.playQualityBySource', 'download.qualityBySource']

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
    const targetSettingKeys = Object.keys(targetSetting)

    const processKey = (key: keyof LX.AppSetting) => {
      const targetValue: any = targetSetting[key]
      const isPrimitive = checkPrimitiveType(targetValue)
      let shouldSkip = false
      
      if (!isPrimitive && !DEEP_KEYS.includes(key as string)) {
        shouldSkip = true
      } else if (DEEP_KEYS.includes(key as string)) {
        if (Array.isArray(targetValue) && Array.isArray(originSettingCopy[key])) {
          if (arraysEqual(targetValue, originSettingCopy[key])) shouldSkip = true
        } else if (typeof targetValue === 'object' && typeof originSettingCopy[key] === 'object' && targetValue !== null && originSettingCopy[key] !== null) {
          if (JSON.stringify(targetValue) === JSON.stringify(originSettingCopy[key])) shouldSkip = true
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

    // 始终以「传入的设置(targetSetting)」为准遍历，确保所有云端/导入的键都被应用；
    // 设备本地独有的键会保留在 originSettingCopy 中，不会被丢弃。
    // 旧逻辑：当设备本地键数 ≤ 云端键数时只遍历本地键，导致云端独有键被静默丢弃
    // （表现为「本机同步正常、另一台设备无法同步」）。
    for (const key of targetSettingKeys as Array<keyof LX.AppSetting>) {
      processKey(key)
    }
  }

  // 后处理：确保 common.navOrder 包含默认配置中新增的项（如 nav_xiaoai）
  const defaultOrder = defaultSetting['common.navOrder'] as NAV_ID_Type[]
  const currentOrder = originSettingCopy['common.navOrder'] as NAV_ID_Type[] | undefined
  if (currentOrder && defaultOrder) {
    const currentSet = new Set(currentOrder)
    const missing = defaultOrder.filter(id => !currentSet.has(id))
    if (missing.length > 0) {
      const newOrder = [...currentOrder]
      for (const id of missing) {
        const defaultIdx = defaultOrder.indexOf(id)
        if (defaultIdx > 0) {
          const prevId = defaultOrder[defaultIdx - 1]
          const prevIdx = newOrder.indexOf(prevId)
          if (prevIdx >= 0) {
            newOrder.splice(prevIdx + 1, 0, id)
            continue
          }
        }
        newOrder.push(id)
      }
      originSettingCopy['common.navOrder'] = newOrder
      updatedSettingKeys.push('common.navOrder')
      updatedSetting['common.navOrder'] = newOrder
    }
  }
  // 后处理：移除已废弃的 nav_play_stats（听歌统计入口已并入 nav_play_history）
  const currentOrderPostFix = originSettingCopy['common.navOrder'] as NAV_ID_Type[] | undefined
  if (currentOrderPostFix && currentOrderPostFix.includes('nav_play_stats' as NAV_ID_Type)) {
    originSettingCopy['common.navOrder'] = currentOrderPostFix.filter((id) => id !== 'nav_play_stats')
    updatedSettingKeys.push('common.navOrder')
    updatedSetting['common.navOrder'] = originSettingCopy['common.navOrder']
  }
  const currentFlatPostFix = originSettingCopy['common.navFlatOrder'] as NAV_ID_Type[] | undefined
  if (currentFlatPostFix && currentFlatPostFix.includes('nav_play_stats' as NAV_ID_Type)) {
    originSettingCopy['common.navFlatOrder'] = currentFlatPostFix.filter((id) => id !== 'nav_play_stats')
    updatedSettingKeys.push('common.navFlatOrder')
    updatedSetting['common.navFlatOrder'] = originSettingCopy['common.navFlatOrder']
  }
  const currentStatusPostFix = originSettingCopy['common.navStatus'] as Record<string, boolean> | undefined
  if (currentStatusPostFix && 'nav_play_stats' in currentStatusPostFix) {
    delete currentStatusPostFix['nav_play_stats']
    updatedSettingKeys.push('common.navStatus')
    updatedSetting['common.navStatus'] = { ...currentStatusPostFix }
  }
  // 后处理：确保 common.navStatus 包含默认配置中新增的项
  if (defaultSetting['common.navStatus']) {
    const currentStatus = originSettingCopy['common.navStatus'] as Record<string, boolean> | undefined
    if (currentStatus) {
      let statusChanged = false
      for (const [k, v] of Object.entries(defaultSetting['common.navStatus'])) {
        if (!(k in currentStatus)) {
          currentStatus[k] = v as boolean
          statusChanged = true
        }
      }
      if (statusChanged) {
        updatedSettingKeys.push('common.navStatus')
        updatedSetting['common.navStatus'] = { ...currentStatus }
      }
    }
  }

  // 后处理：确保 common.navFlatOrder 包含默认配置中新增的项（如 nav_xiaoai）
  // navFlatOrder 是「分组关闭」时的扁平排序快照，旧版本升级后会缺后来新增的导航项，
  // 导致侧边栏/横向滑动在分组关闭时丢失新功能入口，必须与 navOrder 一样补漏。
  const currentFlatOrder = originSettingCopy['common.navFlatOrder'] as NAV_ID_Type[] | undefined
  if (currentFlatOrder && currentFlatOrder.length > 0 && defaultOrder) {
    const flatCurrentSet = new Set(currentFlatOrder)
    const flatMissing = defaultOrder.filter(id => !flatCurrentSet.has(id))
    if (flatMissing.length > 0) {
      const newFlatOrder = [...currentFlatOrder]
      for (const id of flatMissing) {
        const defaultIdx = defaultOrder.indexOf(id)
        if (defaultIdx > 0) {
          const prevId = defaultOrder[defaultIdx - 1]
          const prevIdx = newFlatOrder.indexOf(prevId)
          if (prevIdx >= 0) {
            newFlatOrder.splice(prevIdx + 1, 0, id)
            continue
          }
        }
        newFlatOrder.push(id)
      }
      originSettingCopy['common.navFlatOrder'] = newFlatOrder
      updatedSettingKeys.push('common.navFlatOrder')
      updatedSetting['common.navFlatOrder'] = newFlatOrder
    }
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

  const updatedSetting = updateSetting(setting, true)
  void saveData(storageDataPrefix.setting, updatedSetting.setting)

  return updatedSetting
}
