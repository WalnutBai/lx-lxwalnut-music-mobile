import { memo } from 'react'

import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => (
  <PlayerSwitch
    settingKey="player.isAutoCleanPlayedList"
    labelKey="setting_play_auto_clean_played_list"
    last={last}
  />
))
