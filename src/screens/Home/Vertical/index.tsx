import { memo } from 'react'
import Content from './Content'

export default memo(({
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
})
