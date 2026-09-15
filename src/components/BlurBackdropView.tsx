import { requireNativeComponent, type NativeSyntheticEvent, type ViewProps } from 'react-native'

interface BlurState {
  state: 'applied' | 'cleared' | 'fallback-image-blur' | 'dropped'
  api: number
  radiusDp: number
  radiusPx: number
}

interface BlurBackdropViewProps extends ViewProps {
  blurRadius: number
  trueGaussian?: boolean
  onBlurStateChange?: (event: NativeSyntheticEvent<BlurState>) => void
}

export default requireNativeComponent<BlurBackdropViewProps>('BlurBackdropView')
