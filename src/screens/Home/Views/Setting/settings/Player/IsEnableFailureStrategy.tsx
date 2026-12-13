import { memo } from 'react'

import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => (
  <PlayerSwitch
    settingKey="player.enableFailureStrategy"
    labelKey="setting_play_failure_enable"
    helpDescKey="setting_play_failure_enable_tip"
    last={last}
  />
))
