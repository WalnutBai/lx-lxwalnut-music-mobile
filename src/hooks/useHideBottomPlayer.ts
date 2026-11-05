import { useNavActiveId, useFullscreenDetailCounts } from '@/store/common/hook'

const HIDE_ON_NAV_IDS: readonly string[] = [
  'nav_setting',
  'nav_plugin_manage',
  'nav_theme',
  'nav_download',
]

export const BOTTOM_PLAYER_HIDDEN_KEY = '__bottom_player_hidden__'

export const useHideBottomPlayer = (): boolean => {
  const navId = useNavActiveId()
  const counts = useFullscreenDetailCounts()
  return HIDE_ON_NAV_IDS.includes(navId) || (counts[BOTTOM_PLAYER_HIDDEN_KEY] ?? 0) > 0
}
