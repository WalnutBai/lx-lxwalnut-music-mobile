import { useSettingValue } from '@/store/setting/hook'
import FlatListUI from './FlatListUI'
import OldListUI from './OldListUI'

export default ({
  onExit,
  initialListId,
}: {
  onExit?: () => void
  initialListId?: string | null
}) => {
  const isOldMyListUI = useSettingValue('list.isOldMyListUI')

  if (isOldMyListUI) {
    return <OldListUI />
  }
  return (
    <FlatListUI
      key={`mylist_${initialListId ?? 'overview'}`}
      onExit={onExit}
      initialListId={initialListId}
    />
  )
}
