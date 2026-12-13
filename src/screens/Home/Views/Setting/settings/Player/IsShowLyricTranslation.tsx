import { memo } from 'react'

import { updateSetting } from '@/core/common'
import { toggleTranslation } from '@/core/lyric'
import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => (
  <PlayerSwitch
    settingKey="player.isShowLyricTranslation"
    labelKey="setting_play_show_translation"
    last={last}
    onChange={(next) => {
      updateSetting({ 'player.isShowLyricTranslation': next })
      void toggleTranslation(next)
    }}
  />
))
