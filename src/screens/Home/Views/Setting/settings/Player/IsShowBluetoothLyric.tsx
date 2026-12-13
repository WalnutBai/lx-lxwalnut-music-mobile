import { memo } from 'react'

import { updateSetting } from '@/core/common'
import { showRemoteLyric } from '@/core/desktopLyric'
import { setLastLyric } from '@/core/player/playInfo'
import { state } from '@/plugins/player/playList'
import { updateNowPlayingTitles } from '@/plugins/player/utils'
import playerState from '@/store/player/state'
import { remoteLyricTip } from '@/utils/tools'
import PlayerSwitch from './PlayerSwitch'

export default memo(({ last = false }: { last?: boolean }) => (
  <PlayerSwitch
    settingKey="player.isShowBluetoothLyric"
    labelKey="setting_play_show_bluetooth_lyric"
    last={last}
    onChange={(isShowBluetoothLyric) => {
      void (async () => {
        if (isShowBluetoothLyric) {
          await remoteLyricTip()
        }
        updateSetting({ 'player.isShowBluetoothLyric': isShowBluetoothLyric })
        void showRemoteLyric(isShowBluetoothLyric)
        if (!isShowBluetoothLyric) {
          setLastLyric()
          void updateNowPlayingTitles(
            (state.prevDuration || 0) * 1000,
            playerState.musicInfo.name,
            playerState.musicInfo.singer ?? '',
            playerState.musicInfo.album ?? ''
          )
        }
      })()
    }}
  />
))
