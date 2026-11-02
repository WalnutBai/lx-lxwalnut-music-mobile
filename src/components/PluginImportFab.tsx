import { memo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'

import { useTheme } from '@/store/theme/hook'

const FAB_SIZE = 56
const FAB_CROSS = 22
const FAB_BAR = 2

/**
 * 插件管理页右下角的「安装插件」悬浮按钮。
 *
 * 2026-11-02 改：点它不再弹 `DorpDownMenu`（贴着按钮往下掉的小菜单），
 * 而是由宿主（`PluginManage`）打开 `PluginInstallSheet` —— 与上游 MusicFree 一致，
 * **从下往上**升起一块「安装插件」面板。
 *
 * ⚠️ 面板本身**不在这里渲染**：它是 `inline` 的页内覆盖层，必须挂在页面根节点上
 * （挂在这个 absolute 小容器里，覆盖层只有按钮那么大）。这里只负责按钮本身。
 */
export default memo(
  ({
    bottom,
    onPress,
    hidden = false,
  }: {
    bottom: number
    onPress: () => void
    /** 面板打开期间把这颗按钮收掉（否则会被面板压住半个） */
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
  /** 面板打开期间收掉（`display:none` 同时挡掉触摸，`opacity:0` 拦不住点击） */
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
