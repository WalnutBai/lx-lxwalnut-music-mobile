import { memo } from 'react'

import MoreBtn from './components/MoreBtn'
import PlayInfo from './components/PlayInfo'
import ControlBtn from './components/ControlBtn'
import { createStyle } from '@/utils/tools'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import PlayerNew from './PlayerNew'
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
