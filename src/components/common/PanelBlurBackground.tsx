import { memo, type ComponentProps } from 'react'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import { useSlideUpPanelTransitioning } from './slideUpPanelTransition'

const PanelBlurBackground = memo((props: ComponentProps<typeof GradientBackground>) => {
  const transitioning = useSlideUpPanelTransitioning()
  return <GradientBackground {...props} freezeBlur={transitioning} />
})

PanelBlurBackground.displayName = 'PanelBlurBackground'

export default PanelBlurBackground
