import Content from './Content'

export default ({
  componentId,
  floatingPlayerSlot,
  fixedPlayerSlot,
  downloadBallSlot,
}: {
  componentId: string
  floatingPlayerSlot?: React.ReactNode
  fixedPlayerSlot?: React.ReactNode
  downloadBallSlot?: React.ReactNode
}) => {
  return (
    <Content
      componentId={componentId}
      floatingPlayerSlot={floatingPlayerSlot}
      fixedPlayerSlot={fixedPlayerSlot}
      downloadBallSlot={downloadBallSlot}
    />
  )
}
