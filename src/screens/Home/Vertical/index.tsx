import { useEffect } from 'react'
import Content from './Content'
import PlayerBar from '@/components/player/PlayerBar'
import commonState from '@/store/common/state'

export default ({ componentId }: { componentId: string }) => {
  useEffect(() => {
    console.log('[OrientationTrace] Vertical布局已挂载', {
      navActiveId: commonState.navActiveId,
      reason: 'Home根据窗口方向渲染Vertical布局',
    })
    return () =>
      console.log('[OrientationTrace] Vertical布局已卸载', {
        navActiveId: commonState.navActiveId,
        reason: 'Home切换到Horizontal布局或组件卸载',
      })
  }, [])

  return (
    <>
      <Content />
      <PlayerBar componentId={componentId} isHome />
    </>
  )
}
