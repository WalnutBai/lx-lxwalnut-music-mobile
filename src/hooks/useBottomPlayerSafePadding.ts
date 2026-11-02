import { useSettingValue } from '@/store/setting/hook'
import { useBottomNavHeight } from '@/context/BottomNavHeightContext'
import { useMeasuredPlayerBarHeight } from '@/store/playerBarMetrics'
import { PLAYER_BAR_SAFE_HEIGHT } from '@/config/constant'
import { useHideBottomPlayer } from './useHideBottomPlayer'

const SAFE_GAP = 8

export const useBottomPlayerSafePadding = () => {
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const measuredHeight = useMeasuredPlayerBarHeight()
  const floatingBottomMargin = useSettingValue('player.floatingPlayerBottomMargin') ?? 0
  const bottomNavHeight = useBottomNavHeight()
  const hideBottomPlayer = useHideBottomPlayer()

  if (hideBottomPlayer) return 0
  if (isFixedBottomPlayer) return 0
  if (measuredHeight > 0) {
    return measuredHeight + Math.max(floatingBottomMargin, 0) + bottomNavHeight + SAFE_GAP
  }
  return PLAYER_BAR_SAFE_HEIGHT
}
