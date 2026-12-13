import { memo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useMusicExistsList } from '@/store/list/hook'
import { scaleSizeW } from '@/utils/pixelRatio'

const sourceLabel = (id: string) => {
  if (id.startsWith('wy__')) return '网易'
  if (id.startsWith('tx__')) return 'QQ'
  if (id.startsWith('kg__')) return '酷狗'
  return '本地'
}

export const GridCell = memo(
  ({
    info,
    selected,
    exists,
    index,
    count,
    onPress,
  }: {
    info: LX.List.MyListInfo
    selected: boolean
    exists: boolean
    index: number
    count?: number
    onPress: (info: LX.List.MyListInfo) => void
  }) => {
    const theme = useTheme()
    const surface = useSurface()
    const source = sourceLabel(String(info.id))
    const meta = count == null ? source : `${source} · ${count} 首`

    return (
      <Pressable
        onPress={() => {
          onPress(info)
        }}
        disabled={exists}
        accessibilityRole="radio"
        accessibilityState={{ selected, disabled: exists }}
        style={({ pressed }) => ({
          width: '50%',
          height: scaleSizeW(48),
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: scaleSizeW(10),
          paddingRight: scaleSizeW(10),
          borderTopWidth: index >= 2 ? StyleSheet.hairlineWidth : 0,
          borderTopColor: surface.border,
          borderRightWidth: index % 2 === 0 ? StyleSheet.hairlineWidth : 0,
          borderRightColor: surface.border,
          backgroundColor: pressed && !exists ? theme['c-primary-background-hover'] : 'transparent',
          opacity: exists ? 0.45 : 1,
        })}
      >
        <View
          style={{
            width: scaleSizeW(2),
            height: scaleSizeW(16),
            marginRight: scaleSizeW(8),
            backgroundColor: selected ? theme['c-primary'] : theme['c-font-label'],
          }}
        />
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
          <Text
            size={13}
            numberOfLines={1}
            ellipsizeMode="tail"
            style={{ fontWeight: '600', color: theme['c-font'] }}
          >
            {info.name || '未命名列表'}
          </Text>
          <Text
            size={9}
            numberOfLines={1}
            style={{
              marginTop: scaleSizeW(3),
              color: theme['c-font-label'],
            }}
          >
            {meta}
          </Text>
        </View>
        <View
          style={{
            width: scaleSizeW(18),
            height: scaleSizeW(18),
            marginLeft: scaleSizeW(8),
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: selected ? theme['c-primary'] : surface.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {selected ? (
            <View
              style={{
                width: scaleSizeW(8),
                height: scaleSizeW(8),
                backgroundColor: theme['c-primary'],
              }}
            />
          ) : null}
        </View>
      </Pressable>
    )
  }
)

export const AddListRow = memo(
  ({
    info,
    musicInfo,
    selected,
    index,
    count,
    onPress,
  }: {
    info: LX.List.MyListInfo
    musicInfo: LX.Music.MusicInfo
    selected: boolean
    index: number
    count?: number
    onPress: (info: LX.List.MyListInfo) => void
  }) => {
    const exists = useMusicExistsList(info, musicInfo)
    return (
      <GridCell
        info={info}
        selected={selected}
        exists={exists}
        index={index}
        count={count}
        onPress={onPress}
      />
    )
  }
)

export const MultiAddListRow = memo(
  ({
    info,
    selected,
    index,
    count,
    onPress,
  }: {
    info: LX.List.MyListInfo
    selected: boolean
    index: number
    count?: number
    onPress: (info: LX.List.MyListInfo) => void
  }) => (
    <GridCell
      info={info}
      selected={selected}
      exists={false}
      index={index}
      count={count}
      onPress={onPress}
    />
  )
)

export const NewListRow = ({ onPress }: { onPress: () => void }) => {
  const theme = useTheme()
  const surface = useSurface()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="新建列表"
      style={({ pressed }) => ({
        height: scaleSizeW(42),
        marginBottom: scaleSizeW(6),
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: scaleSizeW(12),
        borderWidth: StyleSheet.hairlineWidth,
        borderStyle: 'dashed',
        borderColor: theme['c-primary'],
        backgroundColor: pressed ? theme['c-primary-background-hover'] : 'transparent',
      })}
    >
      <Text
        size={13}
        style={{
          marginRight: scaleSizeW(8),
          fontWeight: '700',
          color: theme['c-primary'],
        }}
      >
        +
      </Text>
      <Text size={13} numberOfLines={1} style={{ fontWeight: '700', color: theme['c-primary'] }}>
        新建列表
      </Text>
      <Text
        size={9}
        numberOfLines={1}
        style={{
          marginLeft: scaleSizeW(8),
          flexGrow: 1,
          flexShrink: 1,
          color: theme['c-font-label'],
        }}
      >
        NEW LIST
      </Text>
      <Text size={12} style={{ color: theme['c-primary'] }}>
        ›
      </Text>
      <View style={{ width: 0 }} />
    </Pressable>
  )
}
