import { TouchableOpacity, View } from 'react-native'

import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { useIsPlay } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { usePlayModeToggle } from '@/screens/PlayDetail/components/usePlayModeToggle'
import usePageScale from '../usePageScale'

const MAIN_SIZE_RAW = 42
const SIDE_SIZE_RAW = 36

export default ({ onShowPlaylist }: { onShowPlaylist: () => void }) => {
  const theme = useTheme()
  const isPlay = useIsPlay()
  const color = theme.isDark ? theme['c-font'] : theme['c-primary']
  const { toggleNextPlayMode, playModeIcon } = usePlayModeToggle()
  const { s } = usePageScale()
  const MAIN_SIZE = s(MAIN_SIZE_RAW)
  const SIDE_SIZE = s(SIDE_SIZE_RAW)
  const mainIconSize = Math.round(MAIN_SIZE * 0.52)
  const sideIconSize = Math.round(SIDE_SIZE * 0.58)

  return (
    <View style={{ ...styles.container, height: MAIN_SIZE + s(4) }}>
      <TouchableOpacity
        style={{ ...styles.sideButton, width: SIDE_SIZE, height: SIDE_SIZE }}
        activeOpacity={0.5}
        onPress={toggleNextPlayMode}
      >
        {playModeIcon?.startsWith('svg:') ? (
          <SvgIcon name={playModeIcon.slice(4)} rawSize={sideIconSize} color={color} />
        ) : (
          <Icon name={playModeIcon} rawSize={sideIconSize} color={color} />
        )}
      </TouchableOpacity>
      <TouchableOpacity
        style={{ ...styles.mainButton, width: MAIN_SIZE, height: MAIN_SIZE }}
        activeOpacity={0.5}
        onPress={() => void playPrev()}
      >
        <Icon name="prevMusic" rawSize={mainIconSize} color={color} />
      </TouchableOpacity>
      <TouchableOpacity
        style={{ ...styles.mainButton, width: MAIN_SIZE, height: MAIN_SIZE }}
        activeOpacity={0.5}
        onPress={togglePlay}
      >
        <Icon name={isPlay ? 'pause' : 'play'} rawSize={mainIconSize} color={color} />
      </TouchableOpacity>
      <TouchableOpacity
        style={{ ...styles.mainButton, width: MAIN_SIZE, height: MAIN_SIZE }}
        activeOpacity={0.5}
        onPress={() => void playNext()}
      >
        <Icon name="nextMusic" rawSize={mainIconSize} color={color} />
      </TouchableOpacity>
      <TouchableOpacity
        style={{ ...styles.sideButton, width: SIDE_SIZE, height: SIDE_SIZE }}
        activeOpacity={0.5}
        onPress={onShowPlaylist}
      >
        <Icon name="menu" rawSize={sideIconSize} color={color} />
      </TouchableOpacity>
    </View>
  )
}

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  mainButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})
