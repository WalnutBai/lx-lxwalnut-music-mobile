import { useEffect } from 'react'
import { useHorizontalMode } from '@/utils/hooks'

import Vertical from './Vertical'
import Horizontal from './Horizontal'
import PageContent from '@/components/PageContent'
import StatusBar from '@/components/common/StatusBar'
import { useSettingValue } from '@/store/setting/hook'
import settingActions from '@/store/setting/action'
import { setPlaybackRate } from '@/plugins/player'
import {
  activatePlayDetailProfile,
  beginPlayDetailProfileSync,
  endPlayDetailProfileSync,
} from '@/core/playDetailProfile'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useHorizontalMode()
  const style = useSettingValue('playDetail.style.newUI')
  const profiles = useSettingValue('playDetail.profiles')

  useEffect(() => {
    const activation = activatePlayDetailProfile(style, isHorizontalMode, profiles)
    beginPlayDetailProfileSync()
    settingActions.updateSetting(activation.settings)
    endPlayDetailProfileSync()
    if (global.lx.playerStatus.isInitialized) {
      void setPlaybackRate(activation.profile.playbackRate).catch(() => {})
    }
  }, [isHorizontalMode, profiles, style])

  return (
    <PageContent allowDynamicBackground enableGradientBg>
      <StatusBar />
      {isHorizontalMode ? (
        <Horizontal key="play-detail-horizontal" componentId={componentId} />
      ) : (
        <Vertical key="play-detail-vertical" componentId={componentId} />
      )}
    </PageContent>
  )
}
