import { memo, useCallback } from 'react'
import { View, TouchableOpacity, type LayoutChangeEvent } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import useBottomInset from '@/hooks/useBottomInset'

/**
 * 样式四专属底栏（2026-10-03）。
 *
 * ⚠️ 当前阶段只做「空功能」：5 个入口（首页/搜索/榜单/乐库/我的）仅有视觉与点击高亮，
 * 页面跳转行为待用户后续定义后接入。每个样式的功能独立存在，这里不动 v1~v3 的任何逻辑。
 *
 * 高度（含底部安全区 padding）通过 onLayout 上报给 Content，
 * 经 BottomNavHeightContext 提供给悬浮播放栏做抬升让位。
 */
const BOTTOM_NAV_ITEMS = [
  { key: 'home', labelKey: 'bottom_nav_home', icon: 'home' },
  { key: 'search', labelKey: 'bottom_nav_search', icon: 'search-2' },
  { key: 'top', labelKey: 'bottom_nav_top', icon: 'leaderboard' },
  { key: 'library', labelKey: 'bottom_nav_library', icon: 'album' },
  { key: 'mine', labelKey: 'bottom_nav_mine', icon: 'svg:artist' },
] as const

interface BottomNavProps {
  /** 当前激活 tab（受控于 Content，tab 切换会换页面，如「我的」） */
  activeKey: string
  onSelect: (key: string) => void
  onHeightChange?: (height: number) => void
}

const renderIcon = (name: string, color: string) => {
  if (name.startsWith('svg:')) {
    return <SvgIcon name={name.slice(4)} size={22} color={color} />
  }
  return <Icon name={name} size={22} color={color} />
}

export default memo(({ activeKey, onSelect, onHeightChange }: BottomNavProps) => {
  const theme = useTheme()
  const t = useI18n()
  // 底部安全区自己算（HEAD 语义：6 + inset），不再依赖任何外壳组件
  const bottomInset = useBottomInset()

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      onHeightChange?.(Math.round(e.nativeEvent.layout.height))
    },
    [onHeightChange]
  )

  return (
    <View
      style={[
        styles.container,
        // 2026-10-30：`DockHost` 已删除，底色与底部安全区**回到本组件自己**（HEAD 原样）：
        // 底色 `c-content-background`、`paddingBottom: 6 + 系统导航栏 inset`。
        {
          backgroundColor: theme['c-content-background'],
          paddingTop: 6,
          paddingBottom: 6 + bottomInset,
        },
      ]}
      onLayout={handleLayout}
    >
      {BOTTOM_NAV_ITEMS.map((item) => {
        const isActive = item.key === activeKey
        const iconColor = isActive ? theme['c-primary-font-active'] : theme['c-font-label']
        return (
          <TouchableOpacity
            key={item.key}
            style={styles.item}
            onPress={() => onSelect(item.key)}
            activeOpacity={0.7}
          >
            <View
              style={[
                styles.iconPill,
                { backgroundColor: isActive ? theme['c-primary'] : 'transparent' },
              ]}
            >
              {renderIcon(item.icon, iconColor)}
            </View>
            <Text size={10} style={{ color: isActive ? theme['c-font'] : theme['c-font-label'] }}>
              {t(item.labelKey)}
            </Text>
          </TouchableOpacity>
        )
      })}
    </View>
  )
})

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    // paddingTop / paddingBottom 由渲染处给（HEAD 级 6 / 6）
  },
  item: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconPill: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 16,
    marginBottom: 1,
  },
})
