import { requireNativeComponent, type NativeSyntheticEvent, type ViewProps } from 'react-native'

interface BlurState {
  state: 'native-enabled' | 'image-fallback' | 'configured' | 'cleared' | 'drawn'
  api: number
  algorithm: 'rendereffect' | 'renderscript'
  radiusDp: number
  radiusPx: number
  drawCount?: number
  reused?: boolean
}

interface BlurBackdropViewProps extends ViewProps {
  blurRadius: number
  trueGaussian?: boolean
  downsampleFactor?: number
  forceRenderScript?: boolean
  freezeBlur?: boolean
  onBlurStateChange?: (event: NativeSyntheticEvent<BlurState>) => void
}

export default requireNativeComponent<BlurBackdropViewProps>('BlurBackdropView')
