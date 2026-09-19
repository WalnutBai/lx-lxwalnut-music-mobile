import { useSettingValue } from '@/store/setting/hook'
import FlatListUI from './FlatListUI'
import NewListUI from './NewListUI'
import OldListUI from './OldListUI'

export default () => {
  const isOldMyListUI = useSettingValue('list.isOldMyListUI')
  const uiLayout = useSettingValue('list.uiLayout')

  if (isOldMyListUI) {
    return <OldListUI />
  }
  return uiLayout === 'v1' ? <FlatListUI /> : <NewListUI />
}
