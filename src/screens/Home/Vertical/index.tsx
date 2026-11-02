import { useEffect } from 'react'
import Content from './Content'

export default ({
  componentId,
  floatingPlayerSlot,
}: {
  componentId: string
  floatingPlayerSlot?: React.ReactNode
}) => {
  useEffect(() => {
    return () => {}
  }, [])

  return <Content componentId={componentId} floatingPlayerSlot={floatingPlayerSlot} />
}
