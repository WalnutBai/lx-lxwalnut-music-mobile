import { localizeZhTw } from '@/lang/zhTw'
import { useState, type ReactNode } from 'react'
import { Pressable, TextInput, View } from 'react-native'

import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { SHEET, SheetFrame, useSheetPalette } from '@/components/common/menu/sheetKit'

interface Props {
  count: number
  mode: 'single' | 'multi'
  cover?: string
  songTitle?: string
  artist?: string
  tabs: ReactNode
  atTop: boolean
  onToggleAtTop: () => void
  multi: boolean
  onToggleMulti: () => void
  selectedCount: number
  onClose: () => void
  onConfirm: () => void
  flashSale?: never
  children: ReactNode | ((keyword: string) => ReactNode)
}

const AddMusicPanelV2 = ({
  tabs,
  atTop,
  onToggleAtTop,
  multi,
  onToggleMulti,
  selectedCount,
  onClose,
  onConfirm,
  children,
}: Props) => {
  const { s, palette } = useSheetPalette()
  const [keyword, setKeyword] = useState('')

  const body = typeof children === 'function' ? children(keyword) : children
  const canConfirm = selectedCount > 0

  const pill = (label: string, icon: 'add' | 'multi-select', active: boolean, onPress: () => void) => {
    const iconColor = active ? palette.accentFg : palette.fg
    return (
      <Pressable
        key={label}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
        style={{
          height: s(38),
          borderRadius: s(19),
          paddingHorizontal: s(20),
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: s(6),
          backgroundColor: active ? palette.accent : palette.card,
        }}
      >
        {icon === 'add' ? (
          <Icon name="add-music" rawSize={s(16)} color={iconColor} />
        ) : (
          <SvgIcon name="multi-select" rawSize={s(16)} color={iconColor} />
        )}
        <Text
          size={14}
          color={iconColor}
          style={{ fontWeight: active ? '600' : '400' }}
        >
          {label}
        </Text>
      </Pressable>
    )
  }

  return (
    <SheetFrame title="添加到歌单" onDragClose={onClose} fill>
      <View
        style={{
          height: s(48),
          marginHorizontal: s(SHEET.padX),
          marginTop: s(3),
          marginBottom: s(SHEET.cardGap / 2),
          borderRadius: s(24),
          backgroundColor: palette.card,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(16),
        }}
      >
        <SvgIcon name="fuzzy-search" rawSize={s(17)} color={palette.fg3} />
        <TextInput
          value={keyword}
          onChangeText={setKeyword}
          placeholder={localizeZhTw('搜索')}
          placeholderTextColor={palette.fg3}
          returnKeyType="search"
          style={{
            flexGrow: 1,
            flexShrink: 1,
            marginLeft: s(10),
            padding: 0,
            fontSize: s(14),
            color: palette.fg,
          }}
        />
        {keyword ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="清空搜索"
            hitSlop={8}
            onPress={() => {
              setKeyword('')
            }}
          >
            <Icon name="close" rawSize={s(13)} color={palette.fg3} />
          </Pressable>
        ) : null}
      </View>

      <View style={{ paddingHorizontal: s(SHEET.padX) }}>{tabs}</View>

      <View
        style={{
          flexDirection: 'row',
          gap: s(5),
          paddingHorizontal: s(SHEET.padX),
          marginTop: s(6),
        }}
      >
        {pill(atTop ? '添加到开头' : '添加到结尾', 'add', false, onToggleAtTop)}
        {pill('多选', 'multi-select', multi, onToggleMulti)}
      </View>

      <View style={{ flex: 1, minHeight: 0, marginTop: s(SHEET.cardGap / 2) }}>{body}</View>

      <View
        style={{
          flexDirection: 'row',
          paddingHorizontal: s(SHEET.padX),
          paddingTop: s(6),
          paddingBottom: s(4),
        }}
      >
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="取消"
          style={{
            flex: 1,
            height: s(52),
            marginRight: multi ? s(10) : 0,
            borderRadius: s(14),
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: palette.card,
          }}
        >
          <Text size={15} color={palette.fg} style={{ fontWeight: '600' }}>
            取消
          </Text>
        </Pressable>
        {multi ? (
          <Pressable
            onPress={onConfirm}
            disabled={!canConfirm}
            accessibilityRole="button"
            accessibilityLabel={`添加 ${selectedCount} 个歌单`}
            accessibilityState={{ disabled: !canConfirm }}
            style={{
              flex: 1.6,
              height: s(52),
              borderRadius: s(14),
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: canConfirm ? palette.accent : palette.chip,
              opacity: canConfirm ? 1 : 0.6,
            }}
          >
            <Text
              size={15}
              color={canConfirm ? palette.accentFg : palette.fg2}
              style={{ fontWeight: '700' }}
            >
              {canConfirm ? `添加 ${selectedCount} 个歌单` : '添加'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </SheetFrame>
  )
}

export default AddMusicPanelV2
