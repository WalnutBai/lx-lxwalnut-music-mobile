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
  // 顶栏动作配置是数组（顺序 / 隐藏集合），同理必须进白名单，否则设置项改了不生效。
  'home.topBarActionOrder',
  'home.hiddenTopBarActions',
  // 首页平台胶囊的隐藏集合同上：数组不进白名单会被跳过，表现为「设置改了没反应」。
  'home.hiddenOnlinePlatforms',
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
    已废弃布局档 `'list.uiLayout': 'v5'` 的归一化（2026-10-30）。

    样式五整体撤除：`types/app_setting.d.ts` 的联合类型回到 'v1'–'v4'、`isDockLayout` 只认 'v4'。
    但今天早些时候默认档曾短暂落成 'v5' 并发过一版，这类设备盘上就留着这个死值；
    `compareVer(version,'2.9') < 0` 对它们恒假（version 已是 '2.9'），版本段救不回来。
    后果：`isDockLayout('v5')` 为假 ⇒ 掉回旧 `Vertical/Main.tsx` 外壳、设置里又找不到对应档位，
    用户看到的是「界面莫名变回旧样」。

    ⚠️ 只归一 `'v5'` 这一个已废弃值，**不碰用户手选的 v1/v2/v3**。
    ⚠️ 放在 mergeSetting 而不是版本段：备份导入 / 云同步走 `updateSetting(...)` 整体写回，
    不经过 `initSetting` 的 version 段；放这里才能「写完立刻是合法值」，不必等下一次启动。
    这也是本条唯一的判定点 —— 版本段不再重复判它。
  */
  if ((originSettingCopy['list.uiLayout'] as string | undefined) === 'v5') {
    originSettingCopy['list.uiLayout'] = 'v4'
    updatedSettingKeys.push('list.uiLayout')
    updatedSetting['list.uiLayout'] = 'v4'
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

  /*
    存量设备的「参数调试」默认值升级 —— `playDetail.bgTuneRev` 哨兵键的消费点。

    为什么必须有这一步：`mergeSetting` 对**已存在**的键只保留存储值、不回落到默认值
    （见上面 processKey 的 skip 判定），所以只要设备上存过一次 `playDetail.bgTune`，
    之后无论怎么改 `core/bgTune.ts` 里的 `ORIGINAL_TUNE`（＝软件默认模糊界面参数），
    那台设备都拿不到 —— 表现就是「默认值改完完全没反应，开启模糊界面仍是旧观感」。

    ⚠️ 只能放在这里（启动时读存储之后、`updateSetting` 之前），**不能**放进 `mergeSetting`：
    后者每次 `updateSetting()` 都会跑一遍，用户在参数面板 / 调试界面里的每一次改动
    都会被立刻覆写回默认值。

    ⚠️ 因此：改 `ORIGINAL_TUNE` 时必须同步 +1 `core/bgTune.ts` 的 `BG_TUNE_REV`，
    否则这次改动不会传播到已装设备。

    ⚠️⚠️ 这里的判定只看「存储里的版本号」，而 `playDetail.bgTuneRev` **不在**
    `config/defaultSetting.ts` 里（v1 时在里面，`mergeSetting` 从默认值起算，
    落盘「默认值 ∪ 存储值」时会给每台设备都白补一个当前版本号 ⇒ 读取侧误判成
    「用户改过」⇒ 版本号失效，2026-09-19 踩过）。现在这个键只有两个写入者：
    本迁移（与 `cloneOriginalTune()` 成对写）、以及用户真改参数时的
    `core/common.ts` 的 `updateSetting` 盖章。

    ⚠️ 这一步只负责「让落盘数据自洽」；**真正保证画面立即正确的是读取侧的
    `core/bgTune.ts` 的 `resolveBgTune()`**（`store/setting/hook.ts` 的 `useBgTune` 走它）：
    它不依赖启动时机，运行中的实例 / 热重载 / 不清数据的升级都立即拿到新默认值。
  */
  if (setting && setting['playDetail.bgTuneRev'] !== BG_TUNE_REV) {
    setting['playDetail.bgTune'] = cloneOriginalTune()
    setting['playDetail.bgTuneRev'] = BG_TUNE_REV
  }

  /*
    「背景不透明度」值域的**回退**（setting.version === '2.1'）。

    背景：2.1 那次把两个不透明度滑块（「全局背景不透明度」`theme.picOpacity`、
    「播放详情页不透明度」`playDetail.bgPicOpacity`）从 0–100 收窄成 0–20，
    并把存量值等比 /5（60 → 12）。同日用户澄清：他要改的是**两处模糊度**而不是不透明度，
    于是上限回退到 0–100、默认值回 60。

    ⚠️ 为什么这里还要再动一次数据：只要设备在我改完之后启动过一次，2.1 那一段就跑过了
    （值被 /5、`setting.version` 被写成 '2.1'）。只把上限改回 100 的话，那台设备的
    不透明度会停在 12（= 12%，比原本的 60% 透明得多）。所以这里按 ×5 还原，
    语义完全等价（12/20 = 60/100）。

    ⚠️ 判定用 `version === '2.1'` 而不是版本比较：'2.1' 不是任何其它版本的默认值，
    只有「跑过那次折算」的设备才会停在它上面。于是
      - 从未跑过（version 仍是 '2.0'，值本来就是 0–100 的 60）→ 不命中，原样保留；
      - 新装（setting 为 null）→ 走全默认，根本不进这一段；
      - 跑过（version === '2.1'）→ ×5 还原；随后 `updateSetting` 把 version 落成
        `defaultSetting.version`（'2.2'），下次启动不再命中 —— 幂等。

    ⚠️ 四套独立档案 `playDetail.profiles` 必须一起改：PageContent 读的是
    `usePlayDetailProfileValue('playDetail.bgPicOpacity')`，真正生效的是「当前方向档案」
    里的值，扁平键只是它的镜像（由 `core/playDetailProfile.ts` 在进入/旋转时同步）。
    只改扁平键的话，用户一进播放详情页就会被旧档案值覆盖回去。
  */
  if (setting && setting.version === '2.1') {
    const restoreOpacity = (value: unknown): number | undefined =>
      typeof value === 'number' && Number.isFinite(value)
        ? Math.min(100, Math.max(0, Math.round(value * 5)))
        : undefined

    const globalOpacity = restoreOpacity(setting['theme.picOpacity'])
    if (globalOpacity !== undefined) setting['theme.picOpacity'] = globalOpacity

    const flatOpacity = restoreOpacity(setting['playDetail.bgPicOpacity'])
    if (flatOpacity !== undefined) setting['playDetail.bgPicOpacity'] = flatOpacity

    const profiles = setting['playDetail.profiles'] as LX.PlayDetailProfiles | undefined
    if (profiles && typeof profiles === 'object') {
      const nextProfiles = { ...profiles }
      let changed = false
      for (const key of Object.keys(nextProfiles) as Array<keyof LX.PlayDetailProfiles>) {
        const profile = nextProfiles[key]
        if (!profile || typeof profile !== 'object') continue
        const restored = restoreOpacity(profile.bgPicOpacity)
        if (restored === undefined || restored === profile.bgPicOpacity) continue
        nextProfiles[key] = { ...profile, bgPicOpacity: restored }
        changed = true
      }
      if (changed) setting['playDetail.profiles'] = nextProfiles
    }
  }

  /*
    「底层播放器背景不透明度」默认值升级（55 → 95，只对 `version < '2.3'` 的设备生效）。

    为什么必须有这一步：`mergeSetting` 对**已存在**的键只保留存储值、不回落到默认值
    （见上面 processKey 的 skip 判定），所以只改 `config/defaultSetting.ts` 的话，
    凡是启动过一次的设备都永远停在旧的 55 —— 表现就是「默认值改了完全没反应」。

    ⚠️ 两个条件**同时**成立才改写：
      ① `compareVer(setting.version, '2.3') < 0` —— 这台设备还没跑过本次启动；
      ② 值仍**恰好等于旧默认 55** —— 用户自己拖过的值（60 / 70 / …）一律不动。
    只按 ①：用户把值拖回 55 再重启会被反复覆写；
    只按 ②：同一个版本内每次启动都会触发，等于该值永远拖不到 55。
    跑过一次后 `updateSetting` 会把 version 落成 `defaultSetting.version`（'2.3'），
    下次启动 ① 不再成立 —— 幂等。

    新装设备（`setting` 为 null）走全默认值 95，根本不进这一段。
  */
  if (
    setting &&
    compareVer((setting.version as string) ?? '', '2.3') < 0 &&
    setting['theme.bottomPlayerBgOpacity'] === 55
  ) {
    setting['theme.bottomPlayerBgOpacity'] = 95
  }

  /*
    竖屏新UI「歌词字体大小 / 封面显示大小」默认值升级（200 → 250、100 → 150，2026-09-20）。

    为什么必须有这一步：`mergeSetting` 对**已存在**的键只保留存储值、不回落到默认值
    （见上面 processKey 的 skip 判定），而这两个尺寸真正生效的是
    `playDetail.profiles.v2_portrait` 里的字段。只改 `config/defaultSetting.ts` 与
    `core/playDetailProfile.ts` 的话，凡是进过播放详情页、拖过这两个滑块的设备
    都会永远停在旧值 —— 表现就是「默认值改了完全没反应」。

    ⚠️ 判定要**同时**满足：
      ① `compareVer(setting.version, '2.4') < 0` —— 这台设备还没跑过本次启动；
      ② 值仍**恰好等于旧默认** —— 用户自己拖过的值一律不动。
    只按 ①：用户把值拖回旧默认再重启会被反复覆写；
    只按 ②：同一个版本内每次启动都会触发，等于这两个值永远拖不回旧默认。
    跑过一次后 `updateSetting` 把 version 落成 '2.4'，下次启动 ① 不再成立 —— 幂等。
    新装设备（`setting` 为 null）走全默认值，根本不进这一段。

    ⚠️ 扁平键与档案**必须一起改**：消费方 `usePlayDetailProfileValue` 读的是
    「当前方向档案」，扁平键只是它在进入/旋转时的镜像。只改扁平键的话，
    用户一进播放详情页就会被旧档案值覆盖回去；只改档案则设置面板显示旧值
    （它读扁平键）。两边的旧默认本来就不一致（封面 140 / 100），各自按自己的旧值判定。

    ⚠️ 只有 `v2_portrait`（竖屏新UI）这一套改；v1 竖屏与两套横屏维持原值。
  */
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

  /*
    软件默认主题更换（2026-09-20）：「月里嫦娥」(`mid_autumn`) → 「乌漆嘛黑」(`ming`)。

    为什么必须有这一步：`mergeSetting` 对**已存在**的键只保留存储值、不回落到默认值
    （见上面 processKey 的 skip 判定），所以只改 `config/defaultSetting.ts` 的话，
    凡是启动过一次的设备都会停在旧默认主题「月里嫦娥」—— 表现就是「默认值改了完全没反应」。

    ⚠️ 判定要**同时**满足：
      ① `compareVer(setting.version, '2.5') < 0` —— 这台设备还没跑过本次启动；
      ② `theme.id` 仍**恰好等于旧默认** `'mid_autumn'` —— 这是「用户从没自己选过主题」的判据。
         `theme.id` 是用户显式选择（`core/theme.ts` 里切主题即 `updateSetting({ 'theme.id': id })`），
         所以只跟随从未改过的设备；选过任何别的主题（含自定义主题、以及 1–2 月自动切到的
         `happy_new_year`）一律不动。

    只按 ①：用户把主题选回「月里嫦娥」再重启会被反复覆写；
    只按 ②：同一个版本内每次启动都会触发，等于这个主题再也选不回来。
    跑过一次后 `updateSetting` 把 version 落成 '2.5'，下次启动 ① 不再成立 —— 幂等。
    新装设备（`setting` 为 null）走全默认值 `ming`，根本不进这一段。
  */
  if (
    setting &&
    compareVer((setting.version as string) ?? '', '2.5') < 0 &&
    setting['theme.id'] === 'mid_autumn'
  ) {
    setting['theme.id'] = 'ming'
  }

  /*
    动态背景默认状态升级（2026-09-20，version < '2.6'）：三键同时落位为「开启」——
      - `theme.dynamicBg`（使用动态背景）→ true
      - `theme.dynamicBgGlobal`（动态背景应用到全局）→ true
      - `playDetail.bgStyle`（背景风格）→ 'trueGaussianGradient'（模糊渐变，两个动态背景之一，
        另一个是 'global' 全局模糊）

    为什么必须有这一步：`mergeSetting` 对**已存在**的键只保留存储值、不回落到默认值
    （见 processKey 的 skip 判定）。`playDetail.bgStyle` 的默认值 2026-09-19 已由
    'global' 改为 'trueGaussianGradient'，但当时**没加迁移** —— 凡是启动过一次的设备
    都永远停在旧默认 'global'（全局模糊），表现就是「默认背景还是全局模糊、不是模糊渐变」。
    两个布尔键同理，旧落盘的 false 不会跟随新默认。

    ⚠️ 判定只看 `compareVer(setting.version, '2.6') < 0`（还没跑过本次启动），**不做**
    「值等于旧默认才改」的值守卫 —— 本次意图就是「存量设备统一拉到三连开」，
    存量里的 false / 'global' 无论是旧默认还是手动关的，一律落位；
    跑过一次后 version 落成 '2.6'，之后用户手动关掉任何一个都不会再被覆写 —— 幂等。
    新装设备（setting 为 null）走全默认值，根本不进这一段（三个默认值本就是开启态）。

    ⚠️ 顺序：必须留在 `updateSetting` 之前 —— updateSetting 内 mergeSetting 的 bgStyle
    脏值归一化会把历史值（palette/gradient/blur）擦成 'global'；本段先把存量值直接翻成
    'trueGaussianGradient'（白名单成员），归一化不会再改写它，历史值也不会漏网。
  */
  if (setting && compareVer((setting.version as string) ?? '', '2.6') < 0) {
    // 这三个键默认就是启用态，迁移里不再对 false/true 做判定 —— 直接落位目标值：
    // 默认启用的值写 `=== false` 守卫没有意义（该改的设备一个都漏不掉，不该改的
    // 一个也躲不开），只会把「旧默认落盘」和「用户手动关过」绕成两套分支。
    setting['theme.dynamicBg'] = true
    setting['theme.dynamicBgGlobal'] = true
    setting['playDetail.bgStyle'] = 'trueGaussianGradient'
  }

  /*
    「点击歌曲自动切换播放列表」默认值翻转的补迁移（2026-09-27，version < '2.7'）：
    存量设备上落盘的 `'list.isClickPlayList': false` → true。

    背景：该键 2026-09-08（148067c）引入时默认 **false**，且同一提交把搜索结果 /
    歌单详情页原本写死的「强制走 onPlayList」拆掉了 —— 从此 bilibili 多P
    「点击进分P歌单」这条链路（OnlineList List.tsx handlePress → onPlayList →
    搜索页/歌单详情的 bilibili 分支）也被这个开关闸住。2026-09-19（9751a04）把默认
    改成 true，但没加迁移 —— `mergeSetting` 对已存在的键只保留存储值（processKey 的
    skip 判定），而 09-08 之后启动过的设备都已把 false 落盘。
    表现就是「多P 改成默认开启了，但更新后的用户点多P视频还是直接播放、不进分P歌单」。

    ⚠️ 判定只看 `compareVer(setting.version, '2.7') < 0`（还没跑过本次启动）——
    不对 false/true 做判定：该键默认就是启用态，直接落位目标值即可
    （默认启用的值不写 false/true 判断，判定只会让「用户手动关过」和「旧默认落盘」
    两种情况被同一套分支绕晕，结果却完全一样）。
    存量里的 false 无论是旧默认落盘还是用户手动关的，本次一律拉到 true（与 '2.6'
    动态背景三连开同一口径：本次意图就是「存量设备统一拿到新默认」）；
    跑过一次后 version 落成 '2.7'，之后用户手动关掉不会再被覆写 —— 幂等。
    新装设备（setting 为 null）走全默认值 true，根本不进这一段。
  */
  if (setting && compareVer((setting.version as string) ?? '', '2.7') < 0) {
    setting['list.isClickPlayList'] = true
  }

  /*
    列表「歌手名·专辑名」后缀功能移除（2026-09-27，version < '2.8'）：
    存量设备上落盘的 `'list.isShowAlbumName': true` → false。

    背景：该键原本管的是歌曲列表里「歌手名·专辑名」那段后缀（在线列表
    ListItem / 我的列表 ListItem / 播放列表三处消费）。它的设置项组件在
    2026-09-17（32d9330）被删除（那次把播放详情页改用四套档案字段
    `playDetail.isShowAlbumName`，列表这几处没跟着改造），于是键还在被读、
    开关却没了 —— 老用户此前关过就永远开不回来。既然功能整体移除，
    三处渲染代码已删，这里把存量值统一落位 false，避免同步 / 备份恢复
    又把 true 写回来（`syncHelpers.ts` 的 `updateSetting(settings)` 是整体写回）。

    ⚠️ 判定只看 `compareVer(setting.version, '2.8') < 0`（还没跑过本次启动）——
    不对 false/true 做判定，直接落位目标值 false。
    该键已无界面入口，用户改不了，拉回 false 不会覆盖任何用户意愿；
    跑过一次后 version 落成 '2.8'，幂等。
  */
  if (setting && compareVer((setting.version as string) ?? '', '2.8') < 0) {
    setting['list.isShowAlbumName'] = false
  }

  /*
    默认布局切到「样式四」（2026-10-30，version < '2.9'）：存量设备上落盘的 `'list.uiLayout'` → 'v4'。

    背景：本轮把下游（Kotlin/Compose）的五个界面 + 双 Dock 全部同步到上游，而那些新页面只挂在
    `isDockLayout(uiLayout)` 为真的分支里（`screens/Home/Vertical/Content.tsx` 的样式四分支）。
    默认值若仍停在 'v1'，**默认安装的用户看到的还是旧界面**——这一轮的交付在用户面前等于不存在。

    ⚠️ 判定只看 `compareVer(version, '2.9') < 0`（还没跑过本次启动），**不做「值等于旧默认才改」的守卫**。
    理由与 '2.6'（动态背景三连开）同口径：本次意图就是「存量设备统一切到新默认」，用户此前无论停在
    v1 还是自己挑过 v2/v3/v4，一律落位 'v4'；跑过一次后 version 落成 '2.9'，之后用户手动切回任何一档
    都不会再被覆写 —— 幂等。
    ⚠️ v1–v4 的实现全部保留（`Vertical/Main.tsx` 旧导航 + `Content.tsx` 的新分支并存），用户随时能在
    「列表 UI 样式」里切回去，这不是删功能、只是换默认。
    ⚠️ 与默认值同步：`config/defaultSetting.ts` 的 `'list.uiLayout'` 也已是 'v4'，新装设备走全默认、不进这一段。

    ⚠️ 已废弃值 `'v5'` **不在本节处理**：那是一类「枚举脏值」，判定点收在 `mergeSetting` 的归一化里
    （本次 `updateSetting(setting, true)` 就会跑到）。版本段只回答「还没跑过本次启动」，不重复判值。
  */
  if (setting && compareVer((setting.version as string) ?? '', '2.9') < 0) {
    setting['list.uiLayout'] = 'v4'
  }

  /*
    液态玻璃默认打开（2026-10-30，version < '2.10'）：把存量设备的
    `player.liquidGlassEnabled` 落成 true。

    背景：`defaultSetting.ts` 的默认值已由 false 改为 true（`config/defaultSetting.ts` 那段），
    但**改默认值救不了存量盘** —— 设备上早就存了 `false`，`mergeSetting` 以存储值为准，
    新默认值只在「盘上没有这个键」时才生效。而这次 Dock 双胶囊的液态玻璃正是要给存量用户看的，
    不迁移就等于只有新装用户能看到。

    ⚠️ 判定只看 `compareVer(version, '2.10') < 0`（还没跑过本次启动），**不做「值仍等于旧默认才改」的守卫**。
    理由与 '2.6'（动态背景三连开）、'2.9'（默认样式四）同口径：本轮意图就是「统一打开」。
    代价写清楚：**此前手动关掉过它的用户也会被打开一次**；跑过一次后 version 落成 '2.10'，
    之后用户在「设置 → 播放 → 液态玻璃」里关掉，不会被再覆写 —— 幂等。

    ⚠️ 不改其余参数（`liquidGlassOpacity` / `liquidGlassShadow` / `liquidGlassStyle` /
    `liquidGlassEffect` / `liquidGlassTintOpacity`）：它们没有「默认值翻转」，只是配套参数，
    用户调过的值必须保留。

    ⚠️ 开关打开 ≠ 一定看得到玻璃：还需要 API 33+（`isLiquidGlassSupported()`）与 Dock 布局（样式四）。
    低版本 Android 上这个开关是开的、但不渲染，这是预期，不是故障。
  */
  if (setting && compareVer((setting.version as string) ?? '', '2.10') < 0) {
    setting['player.liquidGlassEnabled'] = true
  }

  const updatedSetting = updateSetting(setting, true)
  void saveData(storageDataPrefix.setting, updatedSetting.setting)

  /*
    遗留键清理（2026-10-30）：`@hot_search_rotation` 已无任何读取方。

    背景：热搜改成下游语义「400 池 → 界面随机 18」（`core/hotSearch.ts`），按日轮转那条链
    （`BATCH_SIZE` / `RotationPage` / `loadRotation` / `rotationQueue`）整段删掉了，池子改存
    `@hot_search_pool`。老设备上残留的旋转游标没有价值，清一次即可。

    ⚠️ 理由更正（2026-10-30 自查）：**不是**为了体积或备份——`getAllDataForSync` 早已不收集
    存储快照（`core/sync/syncHelpers.ts` 里 `data.appStorage` 那段被删了），导出路径根本不会带上它。
    这条清理的唯一理由是「死键 + 死数据不留着」，别把它写成「否则会进备份」。

    影响面（按群规第 5 条先说明）：只删 AsyncStorage 里一个键，内容是旧轮转游标
    （`{ date, pages: { <source>: { current: string[], seen: string[] } } }`），不含任何用户数据。
    每次启动都调一次：键不存在时 `removeData` 内部只做一次 `getItem` 就返回，成本可忽略；
    不做「清理成功就记个标记」的二次状态，因为那要多一个键、复杂度不值。
    幂等：重复调用无副作用。
  */
  void removeData(storageDataPrefix.hotSearchRotation)

  return updatedSetting
}
