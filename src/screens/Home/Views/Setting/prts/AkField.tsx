import { memo, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import Input from '@/components/common/Input'
import Text from '@/components/common/Text'
import { useAk } from './useAk'

interface Props {
  label: string
  labelEn?: string
  icon?: string
  value: string
  onCommit: (text: string) => void
  placeholder?: string
  keyboardType?: 'default' | 'number-pad' | 'numeric' | 'email-address' | 'url'
  secureTextEntry?: boolean
  disabled?: boolean
  editable?: boolean
  last?: boolean
  maxLength?: number
}

export default memo(
  ({
    label,
    labelEn,
    icon,
    value,
    onCommit,
    placeholder,
    keyboardType = 'default',
    secureTextEntry = false,
    disabled = false,
    editable = !disabled,
    last = false,
    maxLength,
  }: Props) => {
    const { ak, s } = useAk()
    const [text, setText] = useState(value)
    const [focused, setFocused] = useState(false)

    useEffect(() => {
      if (focused) return
      setText(value)
    }, [value, focused])

    const commit = () => {
      setFocused(false)
      if (text === value) return
      onCommit(text)
    }

    return (
      <View
        style={{
          minHeight: s(48),
          paddingTop: s(2),
          paddingBottom: s(2),
          paddingLeft: s(12),
          paddingRight: s(12),
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: ak.borderSubtle,
          opacity: disabled ? 0.4 : 1,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <Text size={11} color={ak.fgMuted} numberOfLines={1} style={{ flexShrink: 1 }}>
            {label}
          </Text>
          {labelEn ? (
            <Text
              size={8.5}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                marginLeft: s(6),
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8.5) * 0.14,
                textTransform: 'uppercase',
                flexShrink: 0,
              }}
            >
              {labelEn}
            </Text>
          ) : null}
        </View>
        <View style={{ marginTop: s(2), flexDirection: 'row', alignItems: 'center' }}>
          {icon ? (
            <Icon name={icon} rawSize={s(14)} color={ak.fgMuted} style={{ marginRight: s(6) }} />
          ) : null}
          <View style={{ flex: 1 }}>
        <Input
          value={text}
          size={13}
          editable={editable}
          placeholder={placeholder}
          placeholderTextColor={ak.fgSubtle}
          keyboardType={keyboardType}
          secureTextEntry={secureTextEntry}
          maxLength={maxLength}
          onChangeText={setText}
          onFocus={() => {
            setFocused(true)
          }}
          onBlur={commit}
          onSubmitEditing={commit}
          underlineColorAndroid="transparent"
          selectionColor={ak.accent}
          style={{
            height: s(32),
            borderRadius: 0,
            borderWidth: s(1),
            borderColor: focused ? ak.accent : ak.border,
            paddingHorizontal: s(12),
            paddingVertical: 0,
            marginTop: s(2),
            backgroundColor: 'transparent',
            color: disabled ? ak.fgMuted : ak.fg,
          }}
        />
          </View>
        </View>
      </View>
    )
  }
)
