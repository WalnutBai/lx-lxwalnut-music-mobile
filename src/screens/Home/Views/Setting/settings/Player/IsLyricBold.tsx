import { memo } from 'react'

import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => (
  <PlayerSwitch settingKey="player.isLyricBold" labelKey="setting_play_lyric_bold" last={last} />
))
