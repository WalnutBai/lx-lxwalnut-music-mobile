import { useEffect, useState } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import type { RecPrefs } from './index'

export const usePlayStatsTick = () => {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const handler = () => setTick((v) => v + 1)
    global.app_event.on('playStatsUpdated', handler)
    return () => {
      global.app_event.off('playStatsUpdated', handler)
    }
  }, [])
  return tick
}

export const useLocalRecPrefs = (): RecPrefs => {
  const strength = useSettingValue('localRec.strength')
  const dailyN = useSettingValue('localRec.dailyN')
  const radioN = useSettingValue('localRec.radioN')
  const preferFav = useSettingValue('localRec.preferFav')
  const strengthNum = Number(strength)
  return {
    strength: isNaN(strengthNum) ? 1 : Math.max(0, strengthNum),
    dailyN: Math.max(1, Number(dailyN) || 100),
    radioN: Math.max(1, Number(radioN) || 50),
    preferFav: preferFav !== false,
  }
}

export const useLocalFavorites = (): string[] => useSettingValue('localRec.favorites') ?? []
export const useLocalDislikes = (): string[] => useSettingValue('localRec.dislikes') ?? []
export const useDailyCache = () => useSettingValue('localRec.dailyCache')
