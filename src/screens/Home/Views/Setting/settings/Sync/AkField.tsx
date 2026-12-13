import { memo, useEffect, useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'

import { useAk } from '../../prts/useAk'

interface Props {
  value: string
  onCommit: (value: string) => void
  inline?: boolean
  width?: number
  keyboardType?: 'default' | 'number-pad' | 'numeric' | 'decimal-pad'
  placeholder?: string
  disabled?: boolean
}

export default memo(
  ({
    value,
    onCommit,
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
    }, [value])

    const input = (
      <TextInput
        value={local}
        onChangeText={setLocal}
        onBlur={() => {
          if (local !== value) onCommit(local)
        }}
        onSubmitEditing={() => {
          if (local !== value) onCommit(local)
        }}
        editable={!disabled}
        keyboardType={keyboardType}
        placeholder={placeholder}
        placeholderTextColor={ak.fgSubtle}
        style={{
          minWidth: s(width ?? 72),
          height: s(30),
          paddingHorizontal: s(8),
          color: ak.fg,
          fontSize: s(12),
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ak.borderSubtle,
          backgroundColor: ak.surface3,
          textAlign: inline ? 'center' : 'left',
        }}
      />
    )

    if (inline) return input

    return <View style={{ paddingHorizontal: s(14), paddingVertical: s(8) }}>{input}</View>
  }
)
