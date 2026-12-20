/**
 * @format
 */
import './shim'
import './src/utils/animatedStyleGuard'
import './src/utils/listRenderFix'
import './src/app'
import TrackPlayer from 'react-native-track-player'

TrackPlayer.registerPlaybackService(() => require('./src/plugins/player/service').default)
