import settingState from '@/store/setting/state'
import FlatListUI from './FlatListUI'
import NewListUI from './NewListUI'

export default () =>
  settingState.setting['list.uiLayout'] === 'v1' ? <FlatListUI /> : <NewListUI />
