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
