import { useEffect, useRef, useState } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { useBottomNavHeight } from '@/context/BottomNavHeightContext'
import { useMeasuredPlayerBarHeight } from '@/store/playerBarMetrics'
import { PLAYER_BAR_SAFE_HEIGHT } from '@/config/constant'
import { useHideBottomPlayer } from './useHideBottomPlayer'

const SAFE_GAP = 8

export const PLAYER_BAR_HIDE_DURATION = 280

/*
  The floating bar slides out over PLAYER_BAR_HIDE_DURATION, but `hideBottomPlayer`
  flips at the navigation switch. Releasing the reserved space at that flip makes the
  list grow while the bar is still on screen. Keep the space until the slide has
  finished; on the way back reserve it immediately so the bar slides into it.
*/
const useSettledHidden = (hidden: boolean) => {
  const [settled, setSettled] = useState(hidden)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!hidden) {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      setSettled(false)
      return
    }
    if (settled) return
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setSettled(true)
    }, PLAYER_BAR_HIDE_DURATION)
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [hidden, settled])

  return settled
}

export const useBottomPlayerSafePadding = () => {
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const measuredHeight = useMeasuredPlayerBarHeight()
  const floatingBottomMargin = useSettingValue('player.floatingPlayerBottomMargin') ?? 0
  const bottomNavHeight = useBottomNavHeight()
  const hideBottomPlayer = useHideBottomPlayer()
  const settledHidden = useSettledHidden(hideBottomPlayer)

  if (isFixedBottomPlayer) return 0
  if (settledHidden) return 0
  if (measuredHeight > 0) {
    return measuredHeight + Math.max(floatingBottomMargin, 0) + bottomNavHeight + SAFE_GAP
  }
  return PLAYER_BAR_SAFE_HEIGHT
}
