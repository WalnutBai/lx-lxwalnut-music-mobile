import { memo } from 'react'
import { View } from 'react-native'

import AudioFx from './AudioFx'
import Equalizer from './Equalizer'

export default memo(({ showTitle = true }: { showTitle?: boolean }) => (
  <View>
    <AudioFx showTitle={showTitle} />
    <Equalizer showTitle={showTitle} />
  </View>
))
