import { memo } from 'react'

import MoreBtn from './components/MoreBtn'
import PlayInfo from './components/PlayInfo'
import ControlBtn from './components/ControlBtn'
import { createStyle } from '@/utils/tools'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import PlayerNew from './PlayerNew'
// 转场元素容器：RNN 会把带这个 nativeID 的 view 摘到窗口级 overlay 做入场动画，
// 期间按下其内部按钮会让 RN 测量到「不在任何 ReactRootView 内」的视图而崩进程。
// 详见该组件文件的注释。
import TransitionGuardView from '../../components/TransitionGuardView'

const PlayerOld = memo(({ componentId }: { componentId: string }) => {
  return (
    <TransitionGuardView
      style={styles.container}
      nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}
    >
      <PlayInfo />
      <ControlBtn isNewUI={false} />
      <MoreBtn componentId={componentId} />
    </TransitionGuardView>
  )
})

export default memo(({ componentId, isNewUI }: { componentId: string; isNewUI: boolean }) => {
  return isNewUI ? <PlayerNew componentId={componentId} /> : <PlayerOld componentId={componentId} />
})

const styles = createStyle({
  container: {
    flex: 0,
    width: '100%',
    paddingHorizontal: 15,
    paddingBottom: 15,
    paddingTop: 5,
    flexDirection: 'column',
  },
})
