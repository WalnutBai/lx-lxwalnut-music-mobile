import { memo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'

import { useTheme } from '@/store/theme/hook'

const FAB_SIZE = 56
const FAB_CROSS = 22
const FAB_BAR = 2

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

    return (
      <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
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
      </View>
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
    transform: [{ translateY: -2 }],
  },
  fabBar: {
    position: 'absolute',
    borderRadius: 1,
  },
})
