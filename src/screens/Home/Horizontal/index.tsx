import { useEffect } from 'react'
import { View } from 'react-native'
import Aside from './Aside'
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
  // ⚠️ 横屏侧栏必须恒常驻：它曾由「整屏覆盖」标记门控，旋转时 Home 外壳整树重建，
  // 新挂载的横屏树首帧读到旧标记 → 侧栏被跳过渲染 → 「旋转后侧栏整条消失、卡片撑满、播放栏错位」。
  // 现在横屏打开歌单详情只让顶部那条导航/标题栏让开（见 Home/Horizontal/Header.tsx），侧栏不动。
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
        </View>
      </View>
    </>
  )
}
