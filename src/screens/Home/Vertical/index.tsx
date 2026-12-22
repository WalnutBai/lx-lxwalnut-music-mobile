import Content from './Content'

export default ({
  componentId,
  floatingPlayerSlot,
  fixedPlayerSlot,
}: {
  componentId: string
  floatingPlayerSlot?: React.ReactNode
  fixedPlayerSlot?: React.ReactNode
}) => {
  return (
    <Content
      componentId={componentId}
      floatingPlayerSlot={floatingPlayerSlot}
      fixedPlayerSlot={fixedPlayerSlot}
    />
  )
}
