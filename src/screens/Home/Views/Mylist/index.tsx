import { useSettingValue } from '@/store/setting/hook'
import FlatListUI from './FlatListUI'
import NewListUI from './NewListUI'
import OldListUI from './OldListUI'

/**
 * @param onExit 透传给 `NewListUI`：卡片总览里再按返回时触发。
 * 只有样式三「我的」页内嵌用法传（`Views/OnlinePlaylist/index.tsx` 的 V3MinePage），
 * 其它挂载点（pager 独立页）不传，行为不变。
 */
export default ({ onExit }: { onExit?: () => void }) => {
  const isOldMyListUI = useSettingValue('list.isOldMyListUI')
  const uiLayout = useSettingValue('list.uiLayout')

  if (isOldMyListUI) {
    return <OldListUI />
  }
  return uiLayout === 'v1' ? <FlatListUI /> : <NewListUI onExit={onExit} />
}
