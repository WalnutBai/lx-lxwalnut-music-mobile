import { useSettingValue } from '@/store/setting/hook'
import { PLAYER_BAR_SAFE_HEIGHT } from '@/config/constant'

/**
 * 列表 / 滚动内容底部为播放器让位的 padding。
 * 悬浮模式下播放器覆盖内容，需要留出安全高度；固定布局下播放器在流式布局中占位，padding 归零。
 *
 * ⚠️ 2026-10-30 已**手写还原成 HEAD 语义**：Dock 那套 `useBottomDockSafePadding()` /
 * `dockClearance.ts` 全部删除，这里不再有任何 Dock 分支、不再读 context、不再分档位。
 */
export const useBottomPlayerSafePadding = () => {
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  return isFixedBottomPlayer ? 0 : PLAYER_BAR_SAFE_HEIGHT
}
