import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { useSurface, useTheme } from '@/store/theme/hook'
import { scaleSizeW } from '@/utils/pixelRatio'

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
  children: ReactNode
}

const AddMusicPanel = ({
  count,
  mode,
  cover,
  songTitle,
  artist,
  tabs,
  onClose,
  onConfirm,
  confirmDisabled = false,
  children,
}: Props) => {
  const theme = useTheme()
  const surface = useSurface()
  const [coverFailed, setCoverFailed] = useState(false)

  useEffect(() => {
    setCoverFailed(false)
  }, [cover])

  const initial = (songTitle ?? '').trim().slice(0, 1)

  return (
    <View
      style={{
        overflow: 'hidden',
        borderTopLeftRadius: scaleSizeW(16),
        borderTopRightRadius: scaleSizeW(16),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: surface.border,
        backgroundColor: surface.surface,
      }}
    >
      <PanelSheetBackground />
      <PanelHandle onDragClose={onClose} />
      <View
        style={{
          height: scaleSizeW(52),
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: scaleSizeW(14),
          paddingRight: scaleSizeW(12),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: surface.border,
        }}
      >
        <Text size={16} style={{ fontWeight: '700', color: theme['c-font'] }}>
          添加到列表
        </Text>
        <Text
          size={9}
          numberOfLines={1}
          style={{ marginLeft: scaleSizeW(8), color: theme['c-font-label'] }}
        >
          ADD TO LIST
        </Text>
        <View style={{ flexGrow: 1 }} />
        <Text
          size={15}
          style={{ fontWeight: '700', color: theme['c-primary'] }}
        >
          {String(count)}
        </Text>
        <Text size={8} style={{ marginLeft: scaleSizeW(3), color: theme['c-font-label'] }}>
          首
        </Text>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="关闭"
          style={{
            width: scaleSizeW(26),
            height: scaleSizeW(26),
            marginLeft: scaleSizeW(10),
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: surface.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text size={11} style={{ color: theme['c-font-label'] }}>
            ✕
          </Text>
        </Pressable>
      </View>
      <View
        style={{
          height: scaleSizeW(58),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: scaleSizeW(14),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: surface.border,
        }}
      >
        {mode === 'single' ? (
          <View
            style={{
              width: scaleSizeW(44),
              height: scaleSizeW(44),
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: surface.border,
              backgroundColor: theme['c-primary-background-hover'],
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: scaleSizeW(11),
            }}
          >
            {cover && !coverFailed ? (
              <Image
                url={cover}
                style={{ width: '100%', height: '100%' }}
                onError={() => {
                  setCoverFailed(true)
                }}
              />
            ) : (
              <Text
                size={16}
                numberOfLines={1}
                style={{ fontWeight: '700', color: theme['c-font-label'] }}
              >
                {initial || '·'}
              </Text>
            )}
          </View>
        ) : (
          <View
            style={{
              width: scaleSizeW(44),
              height: scaleSizeW(44),
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: theme['c-primary'],
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: scaleSizeW(11),
            }}
          >
            <Text size={16} style={{ fontWeight: '700', color: theme['c-primary'] }}>
              {count < 10 ? `0${count}` : String(count)}
            </Text>
          </View>
        )}
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }}>
          <Text
            size={14}
            numberOfLines={1}
            ellipsizeMode="tail"
            style={{ fontWeight: '700', color: theme['c-font'] }}
          >
            {mode === 'single' ? (songTitle ?? '') : `已选 ${count} 首歌曲`}
          </Text>
          <Text
            size={11}
            numberOfLines={1}
            style={{ marginTop: scaleSizeW(4), color: theme['c-font-label'] }}
          >
            {mode === 'single' ? (artist ?? '未知歌手') : `${count} tracks selected`}
          </Text>
        </View>
      </View>
      <View style={{ paddingHorizontal: scaleSizeW(12), paddingTop: scaleSizeW(10) }}>{tabs}</View>
      <View style={{ paddingTop: scaleSizeW(6) }}>{children}</View>
      <View
        style={{
          flexDirection: 'row',
          paddingHorizontal: scaleSizeW(12),
          paddingTop: scaleSizeW(12),
          paddingBottom: scaleSizeW(14),
        }}
      >
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="取消"
          style={{
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 0,
            height: scaleSizeW(44),
            marginRight: scaleSizeW(10),
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: surface.border,
          }}
        >
          <Text size={13} style={{ fontWeight: '700', color: theme['c-font'] }}>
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
            flexGrow: 2,
            flexShrink: 1,
            flexBasis: 0,
            height: scaleSizeW(44),
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: confirmDisabled ? surface.elevated : theme['c-primary'],
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: confirmDisabled ? surface.border : theme['c-primary'],
          }}
        >
          <Text
            size={13}
            style={{
              fontWeight: '700',
              color: confirmDisabled ? theme['c-font-label'] : theme['c-primary-font'],
            }}
          >
            添加 {count} 首
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

export default AddMusicPanel
export { AddMusicPanel }
