import { useEffect, useRef } from 'react'

import { Animated, Easing, View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

const HEADER_HEIGHT = 20

interface Props {
  children: React.ReactNode
}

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
