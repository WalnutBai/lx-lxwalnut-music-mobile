import { memo } from 'react'

import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => (
  <PlayerSwitch
    settingKey="player.isHandleAudioFocus"
    labelKey="setting_play_audio_mix"
    invert
    last={last}
  />
))
