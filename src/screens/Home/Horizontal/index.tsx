import { useEffect } from 'react'
import { View } from 'react-native'
import Aside from './Aside'
import PlayerBar from '@/components/player/PlayerBar'
import StatusBar from '@/components/common/StatusBar'
import Header from './Header'
import commonState from '@/store/common/state'
import Main from './Main'
import { createStyle } from '@/utils/tools'

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
  },
  content: {
    flex: 1,
    overflow: 'hidden',
  },
})

export default ({ componentId }: { componentId: string }) => {
  useEffect(() => {
    console.log('[OrientationTrace] Horizontal布局已挂载', {
      navActiveId: commonState.navActiveId,
      reason: 'Home根据窗口方向渲染Horizontal布局',
    })
    return () =>
      console.log('[OrientationTrace] Horizontal布局已卸载', {
        navActiveId: commonState.navActiveId,
        reason: 'Home切换到Vertical布局或组件卸载',
      })
  }, [])

  return (
    <>
      <StatusBar />
      <View style={styles.container}>
        <Aside />
        <View style={styles.content}>
          <Header />
          <Main />
          <PlayerBar componentId={componentId} isHome />
        </View>
      </View>
    </>
  )
}
