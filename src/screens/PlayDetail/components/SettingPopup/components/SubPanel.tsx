import { useImperativeHandle, forwardRef, useRef, type ReactNode } from 'react'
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
import { useBgPic } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { defaultHeaders } from '@/components/common/Image'

export interface SubPanelType {
  show: () => void
}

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
    <AnimatedSlideUpPanel ref={panelRef} height={panelHeight} inline>
      <View style={[styles.container, { backgroundColor: theme['c-root-background'] }]}>
        {/* 与侧栏 / 主面板同序：页面底 → 背景图 */}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-content-background'] }]}
        />
        {bgSource ? (
          <ImageBackground
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { opacity: picOpacity / 100 }]}
            source={bgSource}
            resizeMode="cover"
            blurRadius={blur}
          />
        ) : null}

        {/* 小横条：与主面板 / 更多操作同款 */}
        <View style={styles.handle} />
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
})

export default SubPanel
