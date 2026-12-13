import { memo } from 'react'

import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => (
  <PlayerSwitch settingKey="player.isS2t" labelKey="setting_play_s2t" last={last} />
))
