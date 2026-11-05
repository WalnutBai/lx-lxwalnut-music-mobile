import { useEffect, useRef } from 'react'

import { Animated, Easing, View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

const HEADER_HEIGHT = 20

interface Props {
  children: React.ReactNode
}

/**
 * 全站弹窗（公告 / 更新 / 赞助 / 更新说明 / 协议…）共用的外壳。
 *
 * 2026-11-04 用户要求：
 * 1. **不要遮罩层** —— 原来这层 `centeredView` 铺了 `rgba(50,50,50,.3)` 的灰幕，
 *    弹窗一出整屏变暗，用户明确说「把这个遮罩层给我删了」。现在背景完全透明，
 *    卡片直接浮在页面内容上（点击外部仍然被 overlay 拦住，只是不再压暗）。
 * 2. **要展开动画，不要突然闪现** —— RNN 的 overlay 是瞬间叠上的，所以动画只能自己做：
 *    挂载时 220ms 从 `scale 0.92 + opacity 0` 过渡到 `1 / 1`（ease-out），
 *    看起来是「弹出来」而不是「蹦出来」。
 */
export default ({ children }: Props) => {
  const theme = useTheme()
  const anim = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [anim])

  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] })

  return (
    <View style={styles.centeredView}>
      <Animated.View
        style={[
          styles.modalView,
          {
            backgroundColor: theme['c-popup-background'],
            opacity: anim,
            transform: [{ scale }],
          },
        ]}
      >
        <View
          style={{ ...styles.header, backgroundColor: theme['c-primary-light-100-alpha-100'] }}
        ></View>
        {children}
      </Animated.View>
    </View>
  )
}

const styles = createStyle({
  centeredView: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    // 无遮罩：不铺任何底色（2026-11-04 用户要求删掉遮罩层）
    backgroundColor: 'transparent',
  },
  modalView: {
    maxWidth: '90%',
    minWidth: 320,
    maxHeight: '78%',
    borderRadius: 4,
    // 不用 elevation（圆角轮廓近似会渗出方形暗斑）
  },
  header: {
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'row',
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    height: HEADER_HEIGHT,
  },
})
