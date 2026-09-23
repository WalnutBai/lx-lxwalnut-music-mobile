import { useSettingValue } from '@/store/setting/hook'
import { PLAYER_BAR_SAFE_HEIGHT } from '@/config/constant'

/**
 * 列表 / 滚动内容底部为播放器让位的 padding。
 * 悬浮模式下播放器覆盖内容，需要留出安全高度；固定布局下播放器在流式布局中占位，padding 归零。
 */
export const useBottomPlayerSafePadding = () => {
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  return isFixedBottomPlayer ? 0 : PLAYER_BAR_SAFE_HEIGHT
}
