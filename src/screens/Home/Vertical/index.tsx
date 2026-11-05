import Content from './Content'

export default ({
  componentId,
  floatingPlayerSlot,
}: {
  componentId: string
  floatingPlayerSlot?: React.ReactNode
}) => {
  return <Content componentId={componentId} floatingPlayerSlot={floatingPlayerSlot} />
}
