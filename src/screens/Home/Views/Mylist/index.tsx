import FlatListUI from './FlatListUI'

export default ({
  onExit,
  initialListId,
}: {
  onExit?: () => void
  initialListId?: string | null
}) => {
  return (
    <FlatListUI
      key={`mylist_${initialListId ?? 'overview'}`}
      onExit={onExit}
      initialListId={initialListId}
    />
  )
}
