import {
  createContext,
  useContext,
  useImperativeHandle,
  forwardRef,
  useRef,
  type ReactNode,
} from 'react'
import {
  Dimensions,
  ImageBackground,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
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
}

const SubPanel = forwardRef<SubPanelType, Props>(({ title, height, children }, ref) => {
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  
  const hostContext = useContext(SubPanelHostContext)
  const theme = useTheme()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const scale = getPageScaleSoft(windowWidth)
  const s = (value: number) => Math.round(value * scale)
  const windowH = windowHeight || Dimensions.get('window').height
  const panelHeight = Math.min(height, Math.floor(windowH * 0.8))

  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const pic = customBgPicPath || (dynamicBgGlobal ? dynamicPic : null)
  const picOpacity = theme['bg-opacity']
  const blur = theme['bg-blur']
  const isLandscape = windowWidth > windowHeight
  const themeBg = isLandscape
    ? theme['bg-image-landscape'] || theme['bg-image']
    : theme['bg-image'] || theme['bg-image-landscape']
  const bgSource = pic
    ? { uri: pic, headers: defaultHeaders }
    : typeof themeBg === 'string' && themeBg
      ? { uri: themeBg, headers: defaultHeaders }
      : themeBg

  const hide = () => panelRef.current?.setVisible(false)

  useImperativeHandle(
    ref,
    () => ({
      show() {
        
        ;(hostContext ? hostContext.hide : parentHide)?.()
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
        <View style={styles.handle} />
        <View
          style={[
            styles.header,
            { borderBottomColor: theme['c-border-background'], paddingLeft: s(16) },
          ]}
        >
          <Text style={{ fontSize: s(15), fontWeight: '600' }}>{title}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            hitSlop={8}
            onPress={hide}
            style={styles.closeBtn}
          >
            <Icon name="close" rawSize={s(20)} color={theme['c-font-label']} />
          </TouchableOpacity>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="always"
          contentContainerStyle={{ paddingVertical: s(6), paddingBottom: s(24) }}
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
})

export default SubPanel
