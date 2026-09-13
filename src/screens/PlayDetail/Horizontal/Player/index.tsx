import { memo } from 'react'
import { View } from 'react-native'

import { createStyle } from '@/utils/tools'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { useSettingValue } from '@/store/setting/hook'
import PlayInfoOld from './PlayInfo'
import ControlBtnOld from './ControlBtn'
import ControlBtnNew from './ControlBtnNew'
import { marginLeftRaw } from '../constant'

const PlayerOld = memo(() => (
  <View style={styles.container} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}>
    <ControlBtnOld />
    <PlayInfoOld />
  </View>
))

const PlayerNew = memo(({ onShowPlaylist }: { onShowPlaylist: () => void }) => (
  <View
    style={[styles.container, styles.containerNew]}
    nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}
  >
    <ControlBtnNew onShowPlaylist={onShowPlaylist} />
    <PlayInfoOld />
  </View>
))

export default memo(({ onShowPlaylist }: { onShowPlaylist: () => void }) => {
  const style = useSettingValue('playDetail.style.newUI')
  const isNewUI = style === 'v2' || style === 'v3' || style === true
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
