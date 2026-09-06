import { TouchableOpacity, View } from 'react-native'

import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { useIsPlay } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { scaleSizeW } from '@/utils/pixelRatio'
import { usePlayModeToggle } from '@/screens/PlayDetail/components/usePlayModeToggle'

const MAIN_SIZE = scaleSizeW(42)
const SIDE_SIZE = scaleSizeW(36)

export default () => {
  const theme = useTheme()
  const isPlay = useIsPlay()
  const color = theme.isDark ? theme['c-font'] : theme['c-primary']
  const { toggleNextPlayMode, playModeIcon } = usePlayModeToggle()
  const mainIconSize = Math.round(MAIN_SIZE * 0.52)
  const sideIconSize = Math.round(SIDE_SIZE * 0.58)

  return (
    <View style={styles.container}>
      <TouchableOpacity style={styles.sideButton} activeOpacity={0.5} onPress={toggleNextPlayMode}>
        {playModeIcon?.startsWith('svg:') ? (
          <SvgIcon name={playModeIcon.slice(4)} rawSize={sideIconSize} color={color} />
        ) : (
          <Icon name={playModeIcon} rawSize={sideIconSize} color={color} />
        )}
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.mainButton}
        activeOpacity={0.5}
        onPress={() => void playPrev()}
      >
        <Icon name="prevMusic" rawSize={mainIconSize} color={color} />
      </TouchableOpacity>
      <TouchableOpacity style={styles.mainButton} activeOpacity={0.5} onPress={togglePlay}>
        <Icon name={isPlay ? 'pause' : 'play'} rawSize={mainIconSize} color={color} />
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.mainButton}
        activeOpacity={0.5}
        onPress={() => void playNext()}
      >
        <Icon name="nextMusic" rawSize={mainIconSize} color={color} />
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.sideButton}
        activeOpacity={0.5}
        onPress={() => global.app_event.emit('showPlaylist')}
      >
        <Icon name="menu" rawSize={sideIconSize} color={color} />
      </TouchableOpacity>
    </View>
  )
}

const styles = createStyle({
  container: {
    height: MAIN_SIZE + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  mainButton: {
    width: MAIN_SIZE,
    height: MAIN_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideButton: {
    width: SIDE_SIZE,
    height: SIDE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
