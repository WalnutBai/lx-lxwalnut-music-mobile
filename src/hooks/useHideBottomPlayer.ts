import { useNavActiveId, useFullscreenDetailCounts } from '@/store/common/hook'
import { useToolPage, type ToolPageKey } from '@/core/toolOverlay'

const HIDE_ON_NAV_IDS: readonly string[] = [
  'nav_setting',
  'nav_plugin_manage',
  'nav_theme',
  'nav_download',
]

const HIDE_ON_TOOL_PAGES: readonly ToolPageKey[] = ['plugin', 'theme', 'download', 'setting']

export const BOTTOM_PLAYER_HIDDEN_KEY = '__bottom_player_hidden__'

export const useHideBottomPlayer = (): boolean => {
  const navId = useNavActiveId()
  const counts = useFullscreenDetailCounts()
  const toolPage = useToolPage()
  return (
    HIDE_ON_NAV_IDS.includes(navId) ||
    (toolPage != null && HIDE_ON_TOOL_PAGES.includes(toolPage)) ||
    (counts[BOTTOM_PLAYER_HIDDEN_KEY] ?? 0) > 0
  )
}
