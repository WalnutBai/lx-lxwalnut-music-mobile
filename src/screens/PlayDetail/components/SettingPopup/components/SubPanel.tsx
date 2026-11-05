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
  /** 关闭（供内部按钮在操作完成后收起面板） */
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

/** 供外部（均衡器独立弹窗的入口）收起宿主面板：先关设置弹窗，再开自己的面板 */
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
  // 宿主优先走 Context（自己所在的那个 SettingPopup），模块单例只作兜底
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
        // 先收起宿主面板（播放页设置），避免两层叠在一起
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
      // 本面板收起后，把宿主面板放回来
      onHide={() => (hostContext ? hostContext.show : parentShow)?.()}
    >
      <View style={[styles.container, { backgroundColor: theme['c-root-background'] }]}>
        {/* 统一面板背景（与播放列表 / 更多操作同一份实现） */}
        <PanelSheetBackground />

        {/* 小横条：与主面板 / 更多操作同款 */}
        <View style={styles.handle} />
        {/*
          头部统一（2026-11-03）：与播放页设置 / 更多操作**同一个规格**
            · 标题 15 / 600，左内距 16
            · 关闭 ×：40×40 触区、图标 20、`c-font-label`（原来是 14 + 15 内距，偏小）
          均衡器、音量、变速变调这些二级面板都走这里，所以就一处。
        */}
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
    // 与主面板一致（上游 rpx(28) ≈ 14dp）
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',
  },
  /** 小横条：38×4、圆角 2、上 10 下 8 */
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
  /** 关闭 ×：40×40 触区（与播放页设置 / 更多操作一致） */
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
})

export default SubPanel
