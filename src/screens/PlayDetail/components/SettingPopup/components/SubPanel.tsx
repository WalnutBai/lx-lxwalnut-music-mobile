import { useImperativeHandle, forwardRef, useRef, type ReactNode } from 'react'
import { Dimensions, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'

export interface SubPanelType {
  show: () => void
}

interface Props {
  title: string
  height: number
  children: ReactNode
}

const SubPanel = forwardRef<SubPanelType, Props>(({ title, height, children }, ref) => {
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const theme = useTheme()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const scale = getPageScaleSoft(windowWidth)
  const s = (value: number) => Math.round(value * scale)
  const windowH = windowHeight || Dimensions.get('window').height
  const panelHeight = Math.min(height, Math.floor(windowH * 0.8))

  useImperativeHandle(
    ref,
    () => ({
      show() {
        panelRef.current?.setVisible(true)
      },
    }),
    []
  )

  const hide = () => panelRef.current?.setVisible(false)

  return (
    <AnimatedSlideUpPanel ref={panelRef} height={panelHeight}>
      {/* 二级上滑面板：与设置弹层同一套底 */}
      <View style={[styles.container, { backgroundColor: theme['c-popup-background'] }]}>
        <View
          style={[
            styles.header,
            { borderBottomColor: theme['c-border-background'], paddingLeft: s(15) },
          ]}
        >
          <Text style={{ fontSize: s(15), fontWeight: '600' }}>{title}</Text>
          <TouchableOpacity accessibilityRole="button" onPress={hide} style={{ padding: s(15) }}>
            <Icon name="close" rawSize={s(14)} color={theme['c-font-label']} />
          </TouchableOpacity>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="always"
          contentContainerStyle={{ paddingVertical: s(6) }}
        >
          {children}
        </ScrollView>
      </View>
    </AnimatedSlideUpPanel>
  )
})

SubPanel.displayName = 'SubPanel'

const styles = StyleSheet.create({
  container: {
    flex: 1,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
})

export default SubPanel
