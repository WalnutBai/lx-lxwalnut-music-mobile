import {
  SIDEBAR_NAV_IDS,
  storageDataPrefix,
  storageDataPrefixOld,
  type NAV_ID_Type,
} from '@/config/constant'
import defaultSetting from '@/config/defaultSetting'
import { getData, removeData, saveData } from '@/plugins/storage'
import { normalizeBgTune } from '@/core/bgTune'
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

const DEEP_KEYS = [
  'common.navStatus',
  'common.navOrder',
  'common.sectionExpandedStatus',
  'player.failureStrategy',
  'search.enabledSources',
  'common.localMusic.scanFolders',
  'common.localMusic.blockFolders',
  'common.apiSourceBySource',
  'player.playQualityBySource',
  'player.relayBySource',
  'download.qualityBySource',
  'playDetail.profiles',
  // 参数调试是个对象（7 层参数 + 两层渐变的档位数组）。不在这个白名单里的话，
  // mergeSetting 会把非原始类型的值直接跳过 —— 表现为「面板里改了没反应」。
  'playDetail.bgTune',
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

    // 始终以「传入的设置(targetSetting)」为准遍历，确保所有云端/导入的键都被应用；
    // 设备本地独有的键会保留在 originSettingCopy 中，不会被丢弃。
    // 旧逻辑：当设备本地键数 ≤ 云端键数时只遍历本地键，导致云端独有键被静默丢弃
    // （表现为「本机同步正常、另一台设备无法同步」）。
    for (const key of targetSettingKeys as Array<keyof LX.AppSetting>) {
      processKey(key)
    }
  }

  // 导航只接受当前白名单：过滤旧版本、已删除功能和未知幽灵 ID，并补齐新增入口。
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
  if (!originSettingCopy['common.showExitBtn']) {
    originSettingCopy['common.showExitBtn'] = true
    updatedSettingKeys.push('common.showExitBtn')
    updatedSetting['common.showExitBtn'] = true
  }
  delete settingRecord['theme.mylistDynamicBg']
  delete settingRecord['theme.sidebarDynamicBg']
  delete settingRecord['theme.sidebarFollowCustomTheme']
  delete settingRecord['theme.sidebarFollowGlobal']

  const currentStatus = originSettingCopy['common.navStatus'] as Record<string, boolean> | undefined
  if (currentStatus) {
    const sanitizedStatus = Object.fromEntries(
      Object.entries(currentStatus).filter(([id]) => allowedIds[id as NAV_ID_Type])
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

  // 背景风格收敛为两项（跟随全局 / 真高斯模糊加渐变）：palette / gradient / blur 等历史值与脏值
  // 统一归一到 'global'。migrateSetting 只在「从 v1 之前的旧存储迁移」时才执行，已装用户的存量值
  // 不经过它，必须在这里纠正，否则设置项会出现两个按钮都不选中、而背景渲染仍停在旧分支。
  // ⚠️ 新增背景风格枚举值时必须同步加进下面的白名单，否则该值会被这里当成脏值擦成 'global'。
  const bgStyle = originSettingCopy['playDetail.bgStyle']
  if (
    bgStyle !== 'global' &&
    bgStyle !== 'trueGaussianGradient'
  ) {
    originSettingCopy['playDetail.bgStyle'] = 'global'
    updatedSettingKeys.push('playDetail.bgStyle')
    updatedSetting['playDetail.bgStyle'] = 'global'
  }

  /*
    蒙版预设的脏值归一化 —— 与上面 bgStyle 同理：已装用户的存量值不经过 migrateSetting，
    必须在这里纠正，否则设置项会出现「开关都不选中」而渲染仍停在旧分支。

    2026-09-19 起 UI 上只剩「封面主色」一个开关（删掉了「参考蒙版」与「加强模糊」），
    所以存量值要**就地降档**而不是一律打回 original：
    - `reference` / `referenceBlur` → `original`（那条颜色方案整体下线）
    - `blur` / `tintBlur` → 去掉「加强模糊」那一半，保留颜色方案（`original` / `tint`）
  */
  const bgMaskStyle = originSettingCopy['playDetail.bgMaskStyle']
  if (bgMaskStyle !== undefined && bgMaskStyle !== 'original' && bgMaskStyle !== 'tint') {
    // `tintBlur` 保留颜色方案、丢掉「加强模糊」那一半；其余（含非法值）一律回到原始
    const next = bgMaskStyle === 'tintBlur' ? 'tint' : 'original'
    originSettingCopy['playDetail.bgMaskStyle'] = next
    updatedSettingKeys.push('playDetail.bgMaskStyle')
    updatedSetting['playDetail.bgMaskStyle'] = next
  }

  // 参数调试对象的脏值归一化 —— 逐字段回落，一个字段坏了不会把整份配置清空。
  // 存储里的值可能来自旧版本 / 手改 / 云端同步，形状不可信（档位数组长度也要校验）。
  const bgTune = originSettingCopy['playDetail.bgTune']
  if (bgTune !== undefined) {
    const normalizedBgTune = normalizeBgTune(bgTune)
    if (JSON.stringify(normalizedBgTune) !== JSON.stringify(bgTune)) {
      originSettingCopy['playDetail.bgTune'] = normalizedBgTune
      updatedSettingKeys.push('playDetail.bgTune')
      updatedSetting['playDetail.bgTune'] = normalizedBgTune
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
