import { memo } from 'react'

import MoreBtn from './components/MoreBtn'
import PlayInfo from './components/PlayInfo'
import ControlBtn from './components/ControlBtn'
import { createStyle } from '@/utils/tools'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import useBottomInset from '@/hooks/useBottomInset'
import PlayerNew from './PlayerNew'
import TransitionGuardView from '../../components/TransitionGuardView'

const PLAYER_PADDING_BOTTOM = 15

const PlayerOld = memo(({ componentId }: { componentId: string }) => {
  const bottomInset = useBottomInset()
  return (
    <TransitionGuardView
      style={[styles.container, { paddingBottom: PLAYER_PADDING_BOTTOM + bottomInset }]}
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
    paddingTop: 5,
    flexDirection: 'column',
  },
})
