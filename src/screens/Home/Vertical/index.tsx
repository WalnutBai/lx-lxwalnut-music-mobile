import { useEffect } from 'react'
import Content from './Content'

export default ({
  componentId,
  floatingPlayerSlot,
}: {
  componentId: string
  /** 悬浮层插槽（底部播放栏）：透传给 DrawerLayoutFixed，压在侧边栏之下 */
  floatingPlayerSlot?: React.ReactNode
}) => {
  useEffect(() => {
    return () => {}
  }, [])

  return <Content componentId={componentId} floatingPlayerSlot={floatingPlayerSlot} />
}
