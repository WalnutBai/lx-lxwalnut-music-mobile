import { useEffect, useRef, useState } from 'react'
import { View, findNodeHandle } from 'react-native'
import Content from './Content'
import PlayerBar from '@/components/player/PlayerBar'
import commonState from '@/store/common/state'

export default ({ componentId }: { componentId: string }) => {
  const contentRef = useRef<View>(null)
  const [contentHandle, setContentHandle] = useState<string>('')

  // Resolve the content View's React native tag on mount and keep it fresh on
  // any remount / re-render; PlayerBar's glass layer uses it as its backdrop
  // source (engine requires a sibling / ancestor container, not the root that
  // would include the glass itself).
  useEffect(() => {
    const tick = () => {
      const id = contentRef.current ? findNodeHandle(contentRef.current) : null
      if (id != null) setContentHandle(String(id))
    }
    tick()
    return undefined
  }, [])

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
      <View ref={contentRef} style={{ flex: 1 }}>
        <Content />
      </View>
      <PlayerBar componentId={componentId} isHome sourceNativeId={contentHandle} />
    </>
  )
}
