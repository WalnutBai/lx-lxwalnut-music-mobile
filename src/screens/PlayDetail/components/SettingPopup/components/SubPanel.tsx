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

/**
 * 二级面板打开时**先收起宿主面板**（播放页设置），关闭后再把它放回来。
 * 两个面板叠在一起视觉很差（用户 2026-11-03）。
 * 宿主在 `SettingPopup` 里用 `bindSubPanelParent` 登记自己的收起/展开方法。
 */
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

/*
  ⚠️ 宿主绑定走 Context（2026-11-03）。
  模块级单例 `parentHide/parentShow` 有个致命问题：竖屏 + 横屏两棵树各挂一个
  `SettingPopup`，都会调 `bindSubPanelParent`，**后挂载的覆盖先挂载的** ——
  结果点「变速/音量」时 `parentHide` 关掉的是另一棵树（隐藏树）里的弹窗，
  自己这个宿主纹丝不动，二级面板被压在下面 =「弹不出来」。
  Context 保证 SubPanel 找到的是**它真正所在的那一个** SettingPopup。
*/
export const SubPanelHostContext = createContext<{
  hide: () => void
  show: () => void
} | null>(null)

interface Props {
  title: string
  height: number
  children: ReactNode
}

/**
 * 二级上滑面板（音量、字体大小这类从设置弹层里再展开的小面板）。
 *
 * ⚠️ 2026-11-03 用户：「子菜单没有适配小白条，背景封面也没改」。
 * 三处对齐主面板 / 侧栏：
 *   ① `inline` —— 页内渲染，底边能画进系统导航条（小白条）区域；
 *   ② 三层背景 —— 根底 → 页面底 → 背景图（透明度 / 模糊度取主题）；
 *   ③ 结构 —— 小横条 + 标题 + 关闭 ×（去掉原来是"顶栏"式的高条）。
 */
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
