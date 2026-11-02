import { memo } from 'react'

import { createStyle } from '@/utils/tools'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { useSettingValue } from '@/store/setting/hook'
import PlayInfoOld from './PlayInfo'
import ControlBtnOld from './ControlBtn'
import ControlBtnNew from './ControlBtnNew'
import { marginLeftRaw } from '../constant'
import usePageScale from '../usePageScale'
import TransitionGuardView from '../../components/TransitionGuardView'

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
    // paddingRight: 15,
    // backgroundColor: 'rgba(0,0,0,0.1)',
  },
  containerNew: {
  },
})
