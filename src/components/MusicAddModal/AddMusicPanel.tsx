import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import PanelHeader from '@/screens/PlayDetail/components/SettingPopup/components/PanelHeader'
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
  const { ak } = useAk()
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
        borderTopColor: ak.border,
        backgroundColor: ak.surface,
      }}
    >
      <PanelSheetBackground />
      <PanelHandle onDragClose={onClose} />
      <PanelHeader
        title="添加到列表"
        subtitle="add to list"
        onClose={onClose}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
            <Text size={15} color={ak.accent} style={{ fontWeight: '700' }}>
              {String(count)}
            </Text>
            <Text size={8} color={ak.fgSubtle} style={{ marginLeft: scaleSizeW(3) }}>
              首
            </Text>
          </View>
        }
      />
      <View
        style={{
          height: scaleSizeW(58),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: scaleSizeW(14),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: ak.border,
        }}
      >
        {mode === 'single' ? (
          <View
            style={{
              width: scaleSizeW(44),
              height: scaleSizeW(44),
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: ak.border,
              backgroundColor: ak.accentSubtle,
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
                style={{ fontWeight: '700', color: ak.fgMuted }}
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
              borderColor: ak.accent,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: scaleSizeW(11),
            }}
          >
            <Text size={16} style={{ fontWeight: '700', color: ak.accent }}>
              {count < 10 ? `0${count}` : String(count)}
            </Text>
          </View>
        )}
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }}>
          <Text
            size={14}
            numberOfLines={1}
            ellipsizeMode="tail"
            style={{ fontWeight: '700', color: ak.fg }}
          >
            {mode === 'single' ? (songTitle ?? '') : `已选 ${count} 首歌曲`}
          </Text>
          <Text
            size={11}
            numberOfLines={1}
            style={{ marginTop: scaleSizeW(4), color: ak.fgMuted }}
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
            borderColor: ak.border,
          }}
        >
          <Text size={13} style={{ fontWeight: '700', color: ak.fg }}>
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
            backgroundColor: confirmDisabled ? ak.surface3 : ak.accent,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: confirmDisabled ? ak.border : ak.accent,
          }}
        >
          <Text
            size={13}
            style={{
              fontWeight: '700',
              color: confirmDisabled ? ak.fgMuted : ak.accentFg,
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
