import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { ImageBackground, ScrollView, StyleSheet, View } from 'react-native'

import Modal, { type ModalType } from '@/components/common/Modal'
import PageTopBar from '@/screens/Home/Vertical/PageTopBar'
import SourceTest from '@/screens/Home/Views/Setting/settings/Basic/SourceTest'
import ErrorBoundary from '@/components/common/ErrorBoundary'
import { useBgPic } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { useWindowSize } from '@/utils/hooks'
import { defaultHeaders } from '@/components/common/Image'

export interface SourceTestPageType {
  show: () => void
}

/**
 * 「音源测试」独立界面（2026-11-03）—— 与「插件排序」同一种进入方式：
 * 自己是一个全屏 `Modal`，盖在插件管理之上，返回即退出。
 *
 * ⚠️ 背景**不再复用 `PageContent`**：
 * `PageContent` 的背景是按 `windowSize` 钉死尺寸画的，放进 `Modal`（Dialog 窗口比窗口矮）
 * 里就变成"被放大裁切"的一整屏 —— 用户反馈"进去之后后面的背景突然变大"。
 * 这里改成与 `PluginSort` 完全一致的三层写法，用 `absoluteFill` 铺满**当前窗口**：
 *   根底 → 页面底 → 壁纸（透明度 / 模糊度取主题）
 */
export default forwardRef<SourceTestPageType, {}>((_props, ref) => {
  const modalRef = useRef<ModalType>(null)
  const [visible, setVisible] = useState(false)
  const bottomPadding = useBottomPlayerSafePadding()
  const theme = useTheme()
  // 当前窗口尺寸（判断横竖屏取哪张壁纸）
  const { width: windowWidth, height: windowHeight } = useWindowSize()

  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const pic = customBgPicPath || (dynamicBgGlobal ? dynamicPic : null)
  /*
    ⚠️ 2026-11-03 用户：「竖屏进这个页面，用的却是横屏那张背景图」。
    原来这里写死了 `bg-image-landscape || bg-image`（横屏优先），
    没看当前方向 —— 竖屏自然也拿到横屏图，被 cover 裁成一团。
    现在按实际方向取，与 `PageContent` / 侧栏同一套规则。
  */
  const isLandscapeNow = windowWidth > windowHeight
  const themeBg = isLandscapeNow
    ? theme['bg-image-landscape'] || theme['bg-image']
    : theme['bg-image'] || theme['bg-image-landscape']
  const bgSource = pic
    ? { uri: pic, headers: defaultHeaders }
    : typeof themeBg === 'string' && themeBg
      ? { uri: themeBg, headers: defaultHeaders }
      : themeBg
  const picOpacity = theme['bg-opacity']
  const blur = theme['bg-blur']

  useImperativeHandle(ref, () => ({
    show() {
      setVisible(true)
      // `Modal` 挂载后才能 `setVisible(true)`，否则首帧动画会丢
      requestAnimationFrame(() => modalRef.current?.setVisible(true))
    },
  }))

  return visible ? (
    <Modal
      ref={modalRef}
      bgHide={false}
      keyHide
      statusBarPadding={false}
      bgColor="rgba(0,0,0,0.35)"
      onHide={() => setVisible(false)}
    >
      <View style={[styles.root, { backgroundColor: theme['c-root-background'] }]}>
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

        <PageTopBar title="音源测试" onBack={() => modalRef.current?.setVisible(false)} />
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingBottom: bottomPadding + 24 }]}
          keyboardShouldPersistTaps="always"
          showsVerticalScrollIndicator={false}
        >
          <ErrorBoundary title="音源测试界面渲染失败">
            <SourceTest standalone />
          </ErrorBoundary>
        </ScrollView>
      </View>
    </Modal>
  ) : null
})

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 12, paddingTop: 8 },
})
