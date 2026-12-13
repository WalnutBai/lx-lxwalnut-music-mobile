import { memo, useEffect } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import { useTheme } from '@/store/theme/hook'

const FAB_SIZE = 56
const FAB_CROSS = 22
const FAB_BAR = 2
// Matches the bottom player hide slide so the button travels with the reserved space.
const BOTTOM_SLIDE_DURATION = 280

export default memo(
  ({
    bottom,
    onPress,
    hidden = false,
  }: {
    bottom: number
    onPress: () => void

    hidden?: boolean
  }) => {
    const theme = useTheme()
    const plusColor = theme['c-font']
    const bottomOffset = useSharedValue(bottom)

    useEffect(() => {
      bottomOffset.value = withTiming(bottom, { duration: BOTTOM_SLIDE_DURATION })
    }, [bottom, bottomOffset])

    const wrapStyle = useAnimatedStyle(() => ({ bottom: bottomOffset.value }))

    return (
      <Animated.View style={[styles.wrap, wrapStyle]} pointerEvents="box-none">
        <TouchableOpacity
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="安装插件"
          onPress={onPress}
          style={[
            styles.fab,
            { backgroundColor: theme['c-backdrop'] },
            hidden ? styles.fabHidden : null,
          ]}
        >
          <View style={styles.fabCross}>
            <View
              style={[
                styles.fabBar,
                {
                  left: 0,
                  top: (FAB_CROSS - FAB_BAR) / 2,
                  width: FAB_CROSS,
                  height: FAB_BAR,
                  backgroundColor: plusColor,
                },
              ]}
            />
            <View
              style={[
                styles.fabBar,
                {
                  left: (FAB_CROSS - FAB_BAR) / 2,
                  top: 0,
                  width: FAB_BAR,
                  height: FAB_CROSS,
                  backgroundColor: plusColor,
                },
              ]}
            />
          </View>
        </TouchableOpacity>
      </Animated.View>
    )
  }
)

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: 20,
  },
  fab: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },

  fabHidden: {
    display: 'none',
  },
  fabCross: {
    width: FAB_CROSS,
    height: FAB_CROSS,
  },
  fabBar: {
    position: 'absolute',
    borderRadius: 1,
  },
})
