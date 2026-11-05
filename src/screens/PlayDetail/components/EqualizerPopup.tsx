import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import Equalizer from '@/screens/Home/Views/Setting/settings/Equalizer'
import AudioFx from '@/screens/Home/Views/Setting/settings/AudioFx'

type EqualizerPopupType = {
  show: () => void
}

/*
  全局入口：任何地方（设置弹窗快捷区、播放页按钮）都能唤起这个弹窗。
  弹窗实例挂在播放页按钮区，**不随设置弹窗收起而卸载**——
  所以「先收设置弹窗、再开本弹窗」不会出现瞬间消失。
*/
let popupInstance: { show: () => void } | null = null

export const showEqualizerPopup = () => {
  popupInstance?.show()
}

/**
 * 均衡器独立弹窗（从播放详情页按钮区唤出）。
 * 内容 = 原设置页「声音效果」区整体迁移：Equalizer + AudioFx（低音/环绕/响度/混响）。
 */
const EqualizerPopup = forwardRef<EqualizerPopupType>((_props, ref) => {
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const theme = useTheme()
  const { height: windowHeight } = useWindowSize()
  const panelHeight = Math.floor(((windowHeight || 800) * 2) / 3)
  const styles = useMemo(() => createStyles(theme), [theme])

  useImperativeHandle(
    ref,
    () => ({
      show: () => panelRef.current?.setVisible(true),
    }),
    [],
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
      <View style={styles.panelContent}>
        <View style={styles.bgRoot} pointerEvents="none" />
        <View style={styles.bgContent} pointerEvents="none" />
        <View style={styles.handle} />
        <Text style={styles.title} size={16} bold>
          音效与均衡器
        </Text>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <Equalizer showTitle={false} />
          <AudioFx showTitle={false} />
        </ScrollView>
      </View>
    </AnimatedSlideUpPanel>
  )
})

const createStyles = (theme: ReturnType<typeof useTheme>) =>
  StyleSheet.create({
    panelContent: {
      flex: 1,
      overflow: 'hidden',
      borderTopLeftRadius: 14,
      borderTopRightRadius: 14,
      backgroundColor: theme['c-root-background'],
    },
    bgRoot: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: theme['c-root-background'],
    },
    bgContent: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: theme['c-content-background'],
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
    title: {
      textAlign: 'center',
      marginBottom: 8,
    },
    scroll: {
      flex: 1,
    },
    content: {
      paddingHorizontal: 14,
      paddingBottom: 24,
    },
  })

export default EqualizerPopup
