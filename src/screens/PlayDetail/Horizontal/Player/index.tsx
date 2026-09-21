import { memo } from 'react'

import { createStyle } from '@/utils/tools'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { useSettingValue } from '@/store/setting/hook'
import PlayInfoOld from './PlayInfo'
import ControlBtnOld from './ControlBtn'
import ControlBtnNew from './ControlBtnNew'
import { marginLeftRaw } from '../constant'
// 转场元素容器：RNN 会把带这个 nativeID 的 view 摘到窗口级 overlay 做入场动画，
// 期间按下其内部按钮会让 RN 测量到「不在任何 ReactRootView 内」的视图而崩进程。
import TransitionGuardView from '../../components/TransitionGuardView'

const PlayerOld = memo(() => (
  <TransitionGuardView style={styles.container} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}>
    <ControlBtnOld />
    <PlayInfoOld />
  </TransitionGuardView>
))

const PlayerNew = memo(({ onShowPlaylist }: { onShowPlaylist: () => void }) => (
  <TransitionGuardView
    style={[styles.container, styles.containerNew]}
    nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}
  >
    <ControlBtnNew onShowPlaylist={onShowPlaylist} />
    <PlayInfoOld />
  </TransitionGuardView>
))

export default memo(({ onShowPlaylist }: { onShowPlaylist: () => void }) => {
  const style = useSettingValue('playDetail.style.newUI')
  const isNewUI = style !== 'v1' && style !== false
  return isNewUI ? <PlayerNew onShowPlaylist={onShowPlaylist} /> : <PlayerOld />
})

const styles = createStyle({
  container: {
    flexShrink: 0,
    flexGrow: 0,
    marginLeft: marginLeftRaw,
    // paddingRight: 15,
    // backgroundColor: 'rgba(0,0,0,0.1)',
  },
  containerNew: {
    paddingHorizontal: 10,
  },
})
