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

export const useBgTune = (): BgTuneParams => {
  const stored = useSettingValue('playDetail.bgTune')
  const rev = useSettingValue('playDetail.bgTuneRev')
  return useMemo(() => resolveBgTune(stored, rev), [stored, rev])
}

export const resolveSidebarPerf = (value: unknown): LX.SidebarPerf =>
  value === 'low' ? 'low' : 'standard'

export const useSidebarPerf = (): LX.SidebarPerf => {
  const value = useSettingValue('common.sidebarPerf')
  return useMemo(() => resolveSidebarPerf(value), [value])
}
