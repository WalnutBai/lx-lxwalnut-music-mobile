import { useState, type ReactNode } from 'react'
import { Pressable, TextInput, View } from 'react-native'

import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { SHEET, SheetFrame, useSheetPalette } from '@/components/common/menu/sheetKit'

interface Props {
  count: number
  mode: 'single' | 'multi'
  cover?: string
  songTitle?: string
  artist?: string
  tabs: ReactNode
  onClose: () => void
  onConfirm: () => void
  confirmDisabled?: boolean
  children: ReactNode | ((keyword: string) => ReactNode)
}

const AddMusicPanelV2 = ({
  count,
  mode,
  cover: _cover,
  songTitle,
  artist,
  tabs,
  onClose,
  onConfirm,
  confirmDisabled = false,
  children,
}: Props) => {
  const { s, palette } = useSheetPalette()
  const [keyword, setKeyword] = useState('')

  const subtitle =
    mode === 'single'
      ? [songTitle, artist].filter(Boolean).join(' · ')
      : `已选 ${count} 首歌曲`

  const body = typeof children === 'function' ? children(keyword) : children

  return (
    <SheetFrame title="添加到歌单" onDragClose={onClose}>
      {subtitle ? (
        <Text
          size={12}
          color={palette.fg2}
          numberOfLines={1}
          style={{ textAlign: 'center', marginTop: -s(6), marginBottom: s(4) }}
        >
          {subtitle}
        </Text>
      ) : null}

      <View
        style={{
          height: s(46),
          marginHorizontal: s(SHEET.padX),
          marginTop: s(4),
          marginBottom: s(SHEET.cardGap),
          borderRadius: s(23),
          backgroundColor: palette.card,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(14),
        }}
      >
        <Icon name="search" rawSize={s(17)} color={palette.fg3} />
        <TextInput
          value={keyword}
          onChangeText={setKeyword}
          placeholder="搜索"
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

      <View style={{ flexShrink: 1, marginTop: s(SHEET.cardGap) }}>{body}</View>

      <View
        style={{
          flexDirection: 'row',
          paddingHorizontal: s(SHEET.padX),
          paddingTop: s(12),
          paddingBottom: s(8),
        }}
      >
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="取消"
          style={{
            flex: 1,
            height: s(44),
            marginRight: s(10),
            borderRadius: s(12),
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: palette.card,
          }}
        >
          <Text size={14} color={palette.fg} style={{ fontWeight: '600' }}>
            取消
          </Text>
        </Pressable>
        <Pressable
          onPress={onConfirm}
          disabled={confirmDisabled}
          accessibilityRole="button"
          accessibilityLabel={`添加 ${count} 首`}
          accessibilityState={{ disabled: confirmDisabled }}
          style={{
            flex: 1.6,
            height: s(44),
            borderRadius: s(12),
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: confirmDisabled ? palette.chip : palette.accent,
            opacity: confirmDisabled ? 0.6 : 1,
          }}
        >
          <Text
            size={14}
            color={confirmDisabled ? palette.fg2 : palette.accentFg}
            style={{ fontWeight: '700' }}
          >
            添加 {count} 首
          </Text>
        </Pressable>
      </View>
    </SheetFrame>
  )
}

export default AddMusicPanelV2
