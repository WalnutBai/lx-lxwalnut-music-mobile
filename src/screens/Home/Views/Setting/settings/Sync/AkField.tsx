import { memo, useEffect, useState } from 'react'
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native'

import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useAk } from '../../prts/useAk'
import { localizeZhTw } from '@/lang/zhTw'

interface Props {
  label?: string
  icon?: string
  secure?: boolean
  value: string
  onCommit?: (value: string) => void
  onChangeText?: (value: string) => void
  onSubmitEditing?: () => void
  returnKeyType?: TextInputProps['returnKeyType']
  inline?: boolean
  width?: number
  keyboardType?: 'default' | 'number-pad' | 'numeric' | 'decimal-pad' | 'url'
  placeholder?: string
  disabled?: boolean
}

export default memo(
  ({
    label,
    icon,
    secure = false,
    value,
    onCommit,
    onChangeText,
    onSubmitEditing,
    returnKeyType,
    inline = false,
    width,
    keyboardType = 'default',
    placeholder,
    disabled = false,
  }: Props) => {
    const { ak, s } = useAk()
    const [local, setLocal] = useState(value)

    useEffect(() => {
      setLocal(value)
    }, [value, disabled])

    const input = (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minWidth: s(width ?? 72),
          height: s(34),
          borderRadius: s(12),
          paddingHorizontal: s(12),
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ak.borderSubtle,
          backgroundColor: ak.surface3,
        }}
      >
        {icon ? (
          <SvgIcon rawSize={s(13)} name={icon} color={ak.fgSubtle} style={{ marginRight: s(6) }} />
        ) : null}
        <TextInput
          value={disabled ? value : local}
          onChangeText={(text) => {
            if (disabled) return
            setLocal(text)
            onChangeText?.(text)
          }}
          onBlur={() => {
            if (!disabled && local !== value) onCommit?.(local)
          }}
          onSubmitEditing={() => {
            if (disabled) return
            if (local !== value) onCommit?.(local)
            onSubmitEditing?.()
          }}
          editable={!disabled}
          secureTextEntry={secure}
          keyboardType={keyboardType}
          returnKeyType={returnKeyType}
          placeholder={placeholder ? localizeZhTw(placeholder) : placeholder}
          placeholderTextColor={ak.fgSubtle}
          style={{
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 0,
            height: s(32),
            padding: 0,
            color: ak.fg,
            fontSize: s(12.5),
            textAlign: inline ? 'center' : 'left',
          }}
        />
      </View>
    )

    if (inline) return input

    return (
      <View style={{ paddingHorizontal: s(12), paddingVertical: s(2) }}>
        {label ? (
          <Text size={11} color={ak.fgMuted} numberOfLines={1} style={{ marginBottom: s(2) }}>
            {label}
          </Text>
        ) : null}
        {input}
      </View>
    )
  }
)
