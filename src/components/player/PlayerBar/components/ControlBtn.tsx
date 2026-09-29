import { TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { useIsPlay } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { createStyle } from '@/utils/tools'
import { useHorizontalMode, useWindowSize } from '@/utils/hooks'
import { getIconSize, getPlayerBarScale } from '@/utils/pixelRatio'

const BTN_SIZE = 24

// 底栏二次阻尼缩放（见 getPlayerBarScale）：手机恒为 1（与原状逐像素一致），
// 大屏上车机 ≈1.22；图标走 getIconSize（1.3 封顶）×系数，rawSize 跳过内部 scaleSizeW
const useControlScale = () => {
  const { width } = useWindowSize()
  const barScale = getPlayerBarScale(width)
  return {
    btnSize: Math.round(getIconSize(BTN_SIZE) * barScale),
    boxSize: Math.round(46 * barScale),
  }
}

const handlePlayPrev = () => {
  void playPrev()
}
const handlePlayNext = () => {
  void playNext()
}
const handleTogglePlay = () => {
  togglePlay()
}

const PlayPrevBtn = () => {
  const theme = useTheme()
  const { btnSize, boxSize } = useControlScale()

  return (
    <TouchableOpacity
      style={[styles.cotrolBtn, { width: boxSize, height: boxSize }]}
      activeOpacity={0.5}
      onPress={handlePlayPrev}
    >
      <Icon name="prevMusic" color={theme['c-button-font']} rawSize={btnSize} />
    </TouchableOpacity>
  )
}

const PlayNextBtn = () => {
  const theme = useTheme()
  const { btnSize, boxSize } = useControlScale()

  return (
    <TouchableOpacity
      style={[styles.cotrolBtn, { width: boxSize, height: boxSize }]}
      activeOpacity={0.5}
      onPress={handlePlayNext}
    >
      <Icon name="nextMusic" color={theme['c-button-font']} rawSize={btnSize} />
    </TouchableOpacity>
  )
}

const TogglePlayBtn = () => {
  const isPlay = useIsPlay()
  const theme = useTheme()
  const { btnSize, boxSize } = useControlScale()

  return (
    <TouchableOpacity
      style={[styles.cotrolBtn, { width: boxSize, height: boxSize }]}
      activeOpacity={0.5}
      onPress={handleTogglePlay}
    >
      <Icon name={isPlay ? 'pause' : 'play'} color={theme['c-button-font']} rawSize={btnSize} />
    </TouchableOpacity>
  )
}

export default () => {
  const isHorizontalMode = useHorizontalMode()
  return (
    <>
      {/* <TouchableOpacity activeOpacity={0.5} onPress={toggleNextPlayMode}>
        <Text style={{ ...styles.cotrolBtn }}>
          <Icon name={playModeIcon} style={{ color: theme.secondary10 }} size={18} />
        </Text>
      </TouchableOpacity>
    */}
      {/* {btnPrev} */}
      {isHorizontalMode ? <PlayPrevBtn /> : null}
      <TogglePlayBtn />
      <PlayNextBtn />
    </>
  )
}

const styles = createStyle({
  cotrolBtn: {
    width: 46,
    height: 46,
    justifyContent: 'center',
    alignItems: 'center',

    // backgroundColor: '#ccc',
    shadowOpacity: 1,
    textShadowRadius: 1,
  },
})
