import { memo } from 'react'

import { updateSetting } from '@/core/common'
import { toggleRoma } from '@/core/lyric'
import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => (
  <PlayerSwitch
    settingKey="player.isShowLyricRoma"
    labelKey="setting_play_show_roma"
    last={last}
    onChange={(next) => {
      updateSetting({ 'player.isShowLyricRoma': next })
      void toggleRoma(next)
    }}
  />
))
