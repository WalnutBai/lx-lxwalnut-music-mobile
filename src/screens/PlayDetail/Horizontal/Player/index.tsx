import { memo } from 'react'

import { createStyle } from '@/utils/tools'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { useSettingValue } from '@/store/setting/hook'
import PlayInfoOld from './PlayInfo'
import ControlBtnOld from './ControlBtn'
import ControlBtnNew from './ControlBtnNew'
import { marginLeftRaw } from '../constant'
import usePageScale from '../usePageScale'
// 转场元素容器：RNN 会把带这个 nativeID 的 view 摘到窗口级 overlay 做入场动画，
// 期间按下其内部按钮会让 RN 测量到「不在任何 ReactRootView 内」的视图而崩进程。
import TransitionGuardView from '../../components/TransitionGuardView'

// 容器边距由组件按页面等比系数计算（原 createStyle marginLeftRaw 在大屏被
// 1.3 封顶曲线压制，与整页系数脱节）
const PlayerOld = memo(() => {
  const { s } = usePageScale()
  return (
    <TransitionGuardView
      style={[styles.container, { marginLeft: s(marginLeftRaw) }]}
      nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}
    >
      <ControlBtnOld />
      <PlayInfoOld />
    </TransitionGuardView>
  )
})

const PlayerNew = memo(({ onShowPlaylist }: { onShowPlaylist: () => void }) => {
  const { s } = usePageScale()
  return (
    <TransitionGuardView
      style={[
        styles.container,
        styles.containerNew,
        { marginLeft: s(marginLeftRaw), paddingHorizontal: s(10) },
      ]}
      nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}
    >
      <ControlBtnNew onShowPlaylist={onShowPlaylist} />
      <PlayInfoOld />
    </TransitionGuardView>
  )
})

export default memo(({ onShowPlaylist }: { onShowPlaylist: () => void }) => {
  const style = useSettingValue('playDetail.style.newUI')
  const isNewUI = style !== 'v1' && style !== false
  return isNewUI ? <PlayerNew onShowPlaylist={onShowPlaylist} /> : <PlayerOld />
})

const styles = createStyle({
  container: {
    flexShrink: 0,
    flexGrow: 0,
    // marginLeft 改由组件按页面等比系数注入
    // paddingRight: 15,
    // backgroundColor: 'rgba(0,0,0,0.1)',
  },
  containerNew: {
    // paddingHorizontal 改由组件按页面等比系数注入
  },
})
