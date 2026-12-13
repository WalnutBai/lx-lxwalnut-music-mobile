import { memo } from 'react'

import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => (
  <PlayerSwitch
    settingKey="player.enableAutoToggleSource"
    labelKey="setting_play_enable_auto_toggle_source"
    helpDescKey="setting_play_enable_auto_toggle_source_tip"
    last={last}
  />
))
