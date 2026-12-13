import {
  createContext,
  useContext,
  useImperativeHandle,
  forwardRef,
  useRef,
  type ReactNode,
} from 'react'
import { Dimensions, ImageBackground, ScrollView, StyleSheet, View } from 'react-native'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import PanelHeader from './PanelHeader'
import PanelHandle from '@/components/common/PanelHandle'
import { useBgPic } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { defaultHeaders } from '@/components/common/Image'

export interface SubPanelType {
  show: () => void

  hide: () => void
}

let parentHide: (() => void) | null = null
let parentShow: (() => void) | null = null

export const bindSubPanelParent = (hide: () => void, show: () => void) => {
  parentHide = hide
  parentShow = show
  return () => {
    parentHide = null
    parentShow = null
  }
}

export const hideSubPanelParent = () => {
  parentHide?.()
}

export const SubPanelHostContext = createContext<{
  hide: () => void
  show: () => void
} | null>(null)

interface Props {
  title: string
  height: number
  children: ReactNode
  subtitle?: string
  meta?: string
  headerRight?: ReactNode
}

const SubPanel = forwardRef<SubPanelType, Props>(
  ({ title, height, children, subtitle, meta, headerRight }, ref) => {
    const panelRef = useRef<AnimatedSlideUpPanelType>(null)

    const hostContext = useContext(SubPanelHostContext)
    const theme = useTheme()
    const { width: windowWidth, height: windowHeight } = useWindowSize()
    const scale = getPageScaleSoft(windowWidth)
    const s = (value: number) => Math.round(value * scale)
    const windowH = windowHeight || Dimensions.get('window').height
    const panelHeight = Math.min(height, Math.floor(windowH * 0.8))

    const hide = () => panelRef.current?.setVisible(false)

    useImperativeHandle(
      ref,
      () => ({
        show() {
          panelRef.current?.setVisible(true)
        },
        hide,
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [hostContext]
    )

    return (
      <AnimatedSlideUpPanel
        ref={panelRef}
        height={panelHeight}
        inline
        onHide={() => (hostContext ? hostContext.show : parentShow)?.()}
      >
        <View style={[styles.container, { backgroundColor: theme['c-root-background'] }]}>
          {}
          <PanelSheetBackground />

          {}
          <PanelHandle onDragClose={() => panelRef.current?.setVisible(false)} />
          <PanelHeader
            title={title}
            subtitle={subtitle}
            meta={meta}
            right={headerRight}
            onClose={hide}
          />
          <ScrollView
            keyboardShouldPersistTaps="always"
            contentContainerStyle={{ paddingVertical: s(6), paddingBottom: s(24) }}
          >
            {children}
          </ScrollView>
        </View>
      </AnimatedSlideUpPanel>
    )
  }
)

SubPanel.displayName = 'SubPanel'

const styles = StyleSheet.create({
  container: {
    flex: 1,

    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',
  },

  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    marginTop: 10,
    marginBottom: 8,
    backgroundColor: '#a8a8a8',
  },
})

export default SubPanel
