import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { useWindowSize } from '@/utils/hooks'
import { SheetFrame } from '@/components/common/menu/sheetKit'
import AudioFxEqualizer from '@/screens/Home/Views/Setting/settings/AudioFxEqualizer'

type EqualizerPopupType = {
  show: () => void
}

let popupInstance: { show: () => void } | null = null

export const showEqualizerPopup = () => {
  popupInstance?.show()
}

const EqualizerPopup = forwardRef<EqualizerPopupType>((_props, ref) => {
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const { height: windowHeight } = useWindowSize()
  const panelHeight = Math.floor(((windowHeight || 800) * 2) / 3)

  useImperativeHandle(
    ref,
    () => ({
      show: () => panelRef.current?.setVisible(true),
    }),
    []
  )

  useEffect(() => {
    popupInstance = {
      show: () => panelRef.current?.setVisible(true),
    }
    return () => {
      popupInstance = null
    }
  }, [])

  return (
    <AnimatedSlideUpPanel ref={panelRef} height={panelHeight} inline>
      <View style={styles.host}>
        <SheetFrame title="均衡器" onDragClose={() => panelRef.current?.setVisible(false)} fill>
          <View style={{ flex: 1 }}>
            <AudioFxEqualizer />
          </View>
        </SheetFrame>
      </View>
    </AnimatedSlideUpPanel>
  )
})

const styles = StyleSheet.create({
  host: {
    flex: 1,
    justifyContent: 'flex-end',
  },
})

export default EqualizerPopup
