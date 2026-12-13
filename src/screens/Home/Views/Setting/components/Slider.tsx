import AkSlider, { type AkSliderProps } from '@/components/common/AkSlider'
import { createStyle } from '@/utils/tools'

export type SliderProps = AkSliderProps

export default (props: SliderProps) => <AkSlider {...props} style={styles.slider} />

const styles = createStyle({
  slider: {
    flexGrow: 1,
    flexShrink: 1,
    maxWidth: 250,
  },
})
