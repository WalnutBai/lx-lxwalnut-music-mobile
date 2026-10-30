import { useEffect, useMemo, useState } from 'react'
import state from './state'
import { resolveBgTune, type BgTuneParams } from '@/core/bgTune'

export const useSetting = () => {
  const [setting, updateSetting] = useState(state.setting)

  useEffect(() => {
    const handleUpdate = () => {
      updateSetting(state.setting)
    }
    global.state_event.on('configUpdated', handleUpdate)
    return () => {
      global.state_event.off('configUpdated', handleUpdate)
    }
  }, [])

  return setting
}

export const useSettingValue = <T extends keyof LX.AppSetting>(key: T): LX.AppSetting[T] => {
  const [value, update] = useState(state.setting[key])

  useEffect(() => {
    const handleUpdate = (keys: Array<keyof LX.AppSetting>) => {
      if (!keys.includes(key)) return
      update(state.setting[key])
    }
    global.state_event.on('configUpdated', handleUpdate)
    return () => {
      global.state_event.off('configUpdated', handleUpdate)
    }
  }, [key])

  return value
}

/**
 * 首页 / 我的页共用顶栏动作（下游 `homeTopBarActionOrder` + `homeHiddenTopBarActions`）。
 *
 * ⚠️ 6 个 id 里**只有 `analytics` / `download` / `settings` 上游真有页面**：
 *    `navigation/navigation.ts:876` pushPlayStatsScreen、`:831` pushDownloadManagerScreen、设置页已有入口。
 *    `random` / `ai` / `source` 上游**无实现**（无「换一批」、全仓无 AI 聊天、无音源切换弹层）。
 *    渲染方必须跳过这三个 id 并在差异说明里记「未实现」，**不许拿别的图标顶上**。
 *
 * 归一化按下游 `csvIds(default) = (存储ids + 默认ids).distinct()`：
 * 存过的顺序优先（去重、丢未知 id），缺的一律**追加到末尾**（不会插回原位）。
 * ⚠️ 只在读取侧归一化，**不要把结果写回存储** —— 写回等于用户永远无法恢复默认顺序。
 */
export const HOME_TOP_BAR_ACTION_IDS = [
  'random',
  'analytics',
  'ai',
  'download',
  'settings',
  'source',
] as const

export type HomeTopBarActionId = (typeof HOME_TOP_BAR_ACTION_IDS)[number]

const isHomeTopBarActionId = (value: unknown): value is HomeTopBarActionId =>
  typeof value === 'string' && (HOME_TOP_BAR_ACTION_IDS as readonly string[]).includes(value)

/** 纯函数，便于单测/复用：去重、丢未知、补齐缺失 id（追加到末尾） */
export const normalizeTopBarOrder = (stored: unknown): HomeTopBarActionId[] => {
  const result: HomeTopBarActionId[] = []
  if (Array.isArray(stored)) {
    for (const item of stored) {
      if (isHomeTopBarActionId(item) && !result.includes(item)) result.push(item)
    }
  }
  for (const id of HOME_TOP_BAR_ACTION_IDS) {
    if (!result.includes(id)) result.push(id)
  }
  return result
}

/** 隐藏集合：只保留已知 id（顺序无意义，用 Set 语义返回数组） */
const normalizeHidden = (stored: unknown): HomeTopBarActionId[] => {
  if (!Array.isArray(stored)) return []
  return HOME_TOP_BAR_ACTION_IDS.filter((id) => stored.includes(id))
}

/**
 * 读顶栏动作配置。返回三份：完整顺序、被隐藏的、以及**渲染方该用的可见列表**（顺序 − 隐藏）。
 */
export const useHomeTopBarActions = (): {
  order: HomeTopBarActionId[]
  hidden: HomeTopBarActionId[]
  visible: HomeTopBarActionId[]
} => {
  const storedOrder = useSettingValue('home.topBarActionOrder')
  const storedHidden = useSettingValue('home.hiddenTopBarActions')

  return useMemo(() => {
    const order = normalizeTopBarOrder(storedOrder)
    const hidden = normalizeHidden(storedHidden)
    return {
      order,
      hidden,
      visible: order.filter((id) => !hidden.includes(id)),
    }
  }, [storedOrder, storedHidden])
}

/**
 * 侧边栏渲染档位（`common.sidebarPerf`）的**唯一消费口径** —— 抽屉背景层一律走这个，
 * 不要裸 `useSettingValue('common.sidebarPerf') === 'low'` 自己判。
 *
 * 存储里的值可能被云端同步（syncHelpers 整体写回）、配置导入、手改污染，
 * 这里只认 `'low'`，其余（含 undefined / null / 脏值）一律当 `'standard'` ——
 * 失败方向是「按标准档渲染」，不会因为一个脏值把抽屉背景降档。
 *
 * 语义（详见 `config/defaultSetting.ts` 里 `common.sidebarPerf` 那条注释）：
 *   standard → 静止时保留实时高斯，开合动画期间离开实时光路；
 *   low      → 抽屉内永不出现实时高斯（静止也不出现），走一次性静态预模糊位图或纯色兜底。
 * 两档都**不许**改写 `theme.blur` / `playDetail.bgStyle` 等既有键 —— 切回 standard 观感要能原样回来。
 */
export const resolveSidebarPerf = (value: unknown): LX.SidebarPerf =>
  value === 'low' ? 'low' : 'standard'

/**
 * 读侧边栏渲染档位。值变了会经 `configUpdated` 触发重渲染（见上面 useSettingValue），
 * 所以用户在设置里切档位、或云端同步把档位拉过来时，抽屉无需重启即生效。
 */
export const useSidebarPerf = (): LX.SidebarPerf => {
  const value = useSettingValue('common.sidebarPerf')
  // useMemo 不可省：调用方会把它塞进 useMemo/useCallback 依赖，返回新引用没必要
  return useMemo(() => resolveSidebarPerf(value), [value])
}

/**
 * 读「参数调试」参数（`playDetail.bgTune`）—— **渲染与调参一律用这个，不要直接裸读**。
 *
 * 比裸 `useSettingValue('playDetail.bgTune')` 多一层 {@link resolveBgTune}：
 * `playDetail.bgTuneRev` 与当前代码里的版本号（`core/bgTune.ts` 的 `BG_TUNE_REV`）对不上时
 * （存量设备带着重构前的旧默认值、或刚热重载完还没落盘），直接返回 `cloneOriginalTune()` ——
 * 也就是用户在设备上调定、随后被钉进代码的那一份「软件默认模糊界面参数」。
 *
 * 于是「开启模糊界面」与「开启参数调试」在任何入口、任何时刻都拿到同一份数据，
 * **不需要重启、也不需要重新粘贴配置**。用户在面板里的改动由
 * `core/common.ts` 的 `updateSetting()` 盖章（只在**值真的变了**时写 `playDetail.bgTuneRev`），
 * 所以不会被这里当成旧版默认值丢掉。
 *
 * ⚠️ `playDetail.bgTuneRev` **不能**出现在 `config/defaultSetting.ts` 里 ——
 * 否则 `initSetting` 落盘时会给每台设备都补上当前版本号，这里就再也分不出
 * 「用户改过的」和「存量旧值」了（2026-09-19 踩过）。
 */
export const useBgTune = (): BgTuneParams => {
  const stored = useSettingValue('playDetail.bgTune')
  const rev = useSettingValue('playDetail.bgTuneRev')
  /*
    必须 useMemo：`resolveBgTune` 在版本号对不上时会返回一个新对象，
    不缓存的话每次渲染都是新引用，会击穿 `PageContent` 的 useMemo 与
    `GradientBackground` 的 memo，白白重建整条模糊链。
  */
  return useMemo(() => resolveBgTune(stored, rev), [stored, rev])
}
