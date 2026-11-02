import { createStyle } from '@/utils/tools'
import { View } from 'react-native'
import PlayModeBtn from './PlayModeBtn'
import MusicAddBtn from './MusicAddBtn'
import usePageScale from '../usePageScale'

export default () => {
  const { s } = usePageScale()
  return (
    <View style={{ ...styles.container, gap: s(16) }}>
      <MusicAddBtn />
      <PlayModeBtn />
    </View>
  )
}

const styles = createStyle({
  container: {
    flexShrink: 0,
    flexGrow: 0,
    flexDirection: 'column',
    alignItems: 'center',
    // backgroundColor: 'rgba(0,0,0,0.1)',
    justifyContent: 'center',
    position: 'absolute',
    height: '100%',
    left: 0,
    zIndex: 1,
  },
})
