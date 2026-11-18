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

export default forwardRef<SourceTestPageType, {}>((_props, ref) => {
  const modalRef = useRef<ModalType>(null)
  const [visible, setVisible] = useState(false)
  const bottomPadding = useBottomPlayerSafePadding()
  const theme = useTheme()
  
  const { width: windowWidth, height: windowHeight } = useWindowSize()

  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const pic = customBgPicPath || (dynamicBgGlobal ? dynamicPic : null)
  const isLandscapeNow = windowWidth > windowHeight
  const themeBg = isLandscapeNow
    ? theme['bg-image-landscape'] || theme['bg-image']
    : theme['bg-image'] || theme['bg-image-landscape']
  const rawBgSource = pic
    ? { uri: pic, headers: defaultHeaders }
    : typeof themeBg === 'string' && themeBg
      ? { uri: themeBg, headers: defaultHeaders }
      : themeBg
  // 主题内置图（require）不参与浮层/工具页渲染，与底部面板同一条规则
  const bgSource = typeof rawBgSource === 'number' ? null : rawBgSource
  const picOpacity = theme['bg-opacity']
  const blur = theme['bg-blur']

  useImperativeHandle(ref, () => ({
    show() {
      setVisible(true)
      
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
