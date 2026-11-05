import { memo, useCallback, useRef } from 'react'
import { View, TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import Button, { type BtnType } from '@/components/common/Button'
import Menu, { type MenuType } from '@/components/common/Menu'
import { pop } from '@/navigation'
import Text from '@/components/common/Text'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT } from '@/config/constant'

const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)

export type SortMode = 'default' | 'title' | 'size'

const SORT_MENUS = [
  { action: 'default', label: '默认顺序' },
  { action: 'title', label: '按标题' },
  { action: 'size', label: '按大小' },
] as const

const MENU_ITEM_WIDTH = 116
const MENU_ITEM_HEIGHT = 44

export interface HeaderActionsProps {
  searchActive: boolean
  onToggleSearch: () => void
  sort: SortMode
  onSortChange: (sort: SortMode) => void
  onOpenSettings: () => void
}

export const HeaderActions = ({
  searchActive,
  onToggleSearch,
  sort,
  onSortChange,
  onOpenSettings,
}: HeaderActionsProps) => {
  const theme = useTheme()
  const sortBtnRef = useRef<BtnType>(null)
  const menuRef = useRef<MenuType>(null)

  const handleSortPress = useCallback(
    (menu: { action: SortMode; label: string }) => {
      onSortChange(menu.action)
    },
    [onSortChange]
  )

  const showSortMenu = useCallback(() => {
    sortBtnRef.current?.measure((x, y, width, height, pageX, pageY) => {
      menuRef.current?.show(
        { x: Math.ceil(pageX), y: Math.ceil(pageY), w: Math.ceil(width), h: Math.ceil(height) },
        { width: MENU_ITEM_WIDTH, height: MENU_ITEM_HEIGHT }
      )
    })
  }, [])

  return (
    <View style={styles.rightButtons}>
      <TouchableOpacity onPress={onToggleSearch} style={styles.button} activeOpacity={0.7}>
        <Icon
          name="search-2"
          size={18}
          color={searchActive ? theme['c-primary'] : theme['c-font']}
        />
      </TouchableOpacity>
      <Button ref={sortBtnRef} style={styles.button} onPress={showSortMenu}>
        {/* 排序入口统一用上游 sort-outline（列表内歌曲排序，非拖动排序） */}
        <Icon name="sort-outline" size={19} color={theme['c-font']} />
      </Button>
      <TouchableOpacity onPress={onOpenSettings} style={styles.button} activeOpacity={0.7}>
        <Icon name="setting" size={19} color={theme['c-font']} />
      </TouchableOpacity>
      <Menu
        ref={menuRef}
        menus={SORT_MENUS}
        activeId={sort}
        width={MENU_ITEM_WIDTH}
        height={MENU_ITEM_HEIGHT}
        fontSize={14}
        onPress={handleSortPress}
      />
    </View>
  )
}

export default memo(
  ({
    componentId,
    showBack = true,
    searchActive,
    onToggleSearch,
    sort,
    onSortChange,
    onOpenSettings,
  }: {
    componentId?: string
    showBack?: boolean
    searchActive: boolean
    onToggleSearch: () => void
    sort: SortMode
    onSortChange: (sort: SortMode) => void
    onOpenSettings: () => void
  }) => {
    const theme = useTheme()
    const statusBarHeight = useStatusbarHeight()

    return (
      <View style={{ height: HEADER_HEIGHT + statusBarHeight, paddingTop: statusBarHeight }}>
        <View style={styles.container}>
          {showBack ? (
            <TouchableOpacity
              onPress={() => {
                if (componentId) void pop(componentId)
              }}
              style={styles.button}
              activeOpacity={0.7}
            >
              <Icon name="chevron-left" size={18} />
            </TouchableOpacity>
          ) : null}
          <Text numberOfLines={1} size={16} style={styles.title}>
            下载
          </Text>
          <HeaderActions
            searchActive={searchActive}
            onToggleSearch={onToggleSearch}
            sort={sort}
            onSortChange={onSortChange}
            onOpenSettings={onOpenSettings}
          />
        </View>
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
  },
  button: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
    height: HEADER_HEIGHT,
  },
  title: {
    flex: 1,
  },
  rightButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    minWidth: HEADER_HEIGHT,
  },
})
