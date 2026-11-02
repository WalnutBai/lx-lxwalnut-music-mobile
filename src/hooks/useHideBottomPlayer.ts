import { useNavActiveId, useFullscreenDetailCounts } from '@/store/common/hook'

const HIDE_ON_NAV_IDS: readonly string[] = [
  'nav_setting',
  'nav_plugin_manage',
  'nav_theme',
  // 下载：独立 pager 页（2026-11-03），页内自带标题栏、不需要底部播放器
  'nav_download',
]

export const BOTTOM_PLAYER_HIDDEN_KEY = '__bottom_player_hidden__'

export const useHideBottomPlayer = (): boolean => {
  const navId = useNavActiveId()
  const counts = useFullscreenDetailCounts()
  return HIDE_ON_NAV_IDS.includes(navId) || (counts[BOTTOM_PLAYER_HIDDEN_KEY] ?? 0) > 0
}
