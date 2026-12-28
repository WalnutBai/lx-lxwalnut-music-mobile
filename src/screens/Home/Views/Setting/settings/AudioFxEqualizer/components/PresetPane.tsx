import { memo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
import { setSpText } from '@/utils/pixelRatio'
import type { CustomPreset } from '@/utils/equalizer'
import { useAk } from '../../../prts/useAk'
import { localizeZhTw } from '@/lang/zhTw'

const CHIP_H = 30
const ROW_H = 26
const GAP = 5
const COLS = 3

interface Props {
  presets: CustomPreset[]
  selectedId: string | null
  saving: boolean
  name: string
  placeholder: string
  saveLabel: string
  cancelLabel: string
  startLabel: string
  onSelect: (preset: CustomPreset) => void
  onDelete: (id: string) => void
  onStart: () => void
  onChangeName: (name: string) => void
  onSave: () => void
  onCancel: () => void
}

export default memo(
  ({
    presets,
    selectedId,
    saving,
    name,
    placeholder,
    saveLabel,
    cancelLabel,
    startLabel,
    onSelect,
    onDelete,
    onStart,
    onChangeName,
    onSave,
    onCancel,
  }: Props) => {
    const { ak, s } = useAk()
    const theme = useTheme()
    const customFont = theme['font-family'] ? { fontFamily: CUSTOM_FONT_FAMILY } : null
    const [rowWidth, setRowWidth] = useState(0)

    const gap = s(GAP)
    const chipW = rowWidth > 0 ? Math.floor((rowWidth - gap * (COLS - 1)) / COLS) : 0

    return (
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
        <View
          onLayout={(e) => {
            setRowWidth(e.nativeEvent.layout.width)
          }}
          style={{ height: s(CHIP_H) }}
        >
          {presets.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap }}
              accessibilityRole="radiogroup"
            >
              {presets.map((item) => {
                const active = item.id === selectedId
                return (
                  <View
                    key={item.id}
                    style={{
                      width: chipW > 0 ? chipW : s(96),
                      height: s(CHIP_H),
                      flexShrink: 0,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: active ? ak.accent : ak.border,
                      backgroundColor: active ? ak.accent : 'transparent',
                    }}
                  >
                    <Pressable
                      onPress={() => {
                        onSelect(item)
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      accessibilityLabel={item.name}
                      style={{
                        flexGrow: 1,
                        flexShrink: 1,
                        flexBasis: 0,
                        justifyContent: 'center',
                        paddingLeft: s(6),
                        paddingRight: s(18),
                      }}
                    >
                      <Text
                        size={11}
                        color={active ? ak.accentFg : ak.fgSecondary}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                        style={{ fontWeight: active ? '700' : '400' }}
                      >
                        {item.name}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        onDelete(item.id)
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.name} delete`}
                      hitSlop={s(6)}
                      style={{
                        position: 'absolute',
                        right: s(2),
                        top: '50%',
                        marginTop: -s(6),
                        width: s(12),
                        height: s(12),
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: active ? ak.accentFg : ak.fgSubtle,
                      }}
                    >
                      <Text
                        size={8}
                        color={active ? ak.accentFg : ak.fgSubtle}
                        style={{ fontWeight: '700', lineHeight: s(10) }}
                      >
                        ×
                      </Text>
                    </Pressable>
                  </View>
                )
              })}
            </ScrollView>
          ) : null}
        </View>

        {saving ? (
          <View
            style={{
              height: s(ROW_H),
              marginTop: s(GAP),
              flexDirection: 'row',
              alignItems: 'center',
              gap: s(5),
            }}
          >
            <TextInput
              value={name}
              onChangeText={onChangeName}
              placeholder={localizeZhTw(placeholder)}
              placeholderTextColor={ak.fgSubtle}
              maxLength={20}
              autoFocus
              accessibilityLabel={placeholder}
              style={[
                {
                  flexGrow: 1,
                  flexShrink: 1,
                  flexBasis: 0,
                  height: s(ROW_H),
                  paddingHorizontal: s(6),
                  paddingVertical: 0,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: ak.accentMuted,
                  color: ak.fg,
                  fontSize: setSpText(11),
                },
                customFont,
              ]}
            />
            <Pressable
              onPress={onSave}
              accessibilityRole="button"
              accessibilityLabel={saveLabel}
              style={{
                width: s(48),
                height: s(ROW_H),
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: ak.accent,
                backgroundColor: ak.accent,
              }}
            >
              <Text size={11} color={ak.accentFg} style={{ fontWeight: '700' }}>
                {saveLabel}
              </Text>
            </Pressable>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
              style={{
                width: s(48),
                height: s(ROW_H),
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: ak.border,
                backgroundColor: 'transparent',
              }}
            >
              <Text size={11} color={ak.fgSecondary} style={{ fontWeight: '700' }}>
                {cancelLabel}
              </Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={onStart}
            accessibilityRole="button"
            accessibilityLabel={startLabel}
            style={({ pressed }) => ({
              height: s(ROW_H),
              marginTop: s(GAP),
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: StyleSheet.hairlineWidth,
              borderStyle: 'dashed',
              borderColor: pressed ? ak.accent : ak.border,
              backgroundColor: pressed ? ak.accentSubtle : 'transparent',
            })}
          >
            <Text size={11} color={ak.accent} style={{ fontWeight: '700', marginRight: s(5) }}>
              +
            </Text>
            <Text size={11} color={ak.fgSecondary} numberOfLines={1}>
              {startLabel}
            </Text>
          </Pressable>
        )}
      </View>
    )
  }
)
