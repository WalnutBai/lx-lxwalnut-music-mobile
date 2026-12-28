import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import { Keyboard, Pressable, StyleSheet, View } from 'react-native'
import type { InputType, InputProps } from '@/components/common/Input'
import Input from '@/components/common/Input'
import { useTheme } from '@/store/theme/hook'
import { useAk } from '../prts/useAk'
import Text from '@/components/common/Text'

export interface InputItemProps extends InputProps {
  value: string
  label: string
  onChanged: (text: string, callback: (value: string) => void) => void
  onValueChange?: (text: string) => void
  onEdited?: () => void
  prefix?: ReactNode
  compact?: boolean
  onClear?: () => void
  clearLabel?: string
}

export default memo(
  ({ value, label, onChanged, onValueChange, onEdited, prefix, compact = false, onClear, clearLabel, ...props }: InputItemProps) => {
    const [text, setText] = useState(value)
    const textRef = useRef(value)
    const isMountRef = useRef(false)
    const inputRef = useRef<InputType>(null)
    const theme = useTheme()
    const { ak } = useAk()

    const stableOnChanged = useCallback(
      (nextText: string, callback: (value: string) => void) => {
        onChanged?.(nextText, callback)
      },
      [onChanged]
    )

    const saveValue = useCallback(() => {
      stableOnChanged(textRef.current, (nextValue: string) => {
        if (!isMountRef.current) return
        setText(nextValue)
        textRef.current = nextValue
      })
    }, [stableOnChanged])

    useEffect(() => {
      isMountRef.current = true
      return () => {
        isMountRef.current = false
      }
    }, [])

    useEffect(() => {
      const handleKeyboardDidHide = () => {
        if (!inputRef.current?.isFocused()) return
        stableOnChanged(textRef.current, (nextValue) => {
          if (!isMountRef.current) return
          setText(nextValue)
          textRef.current = nextValue
        })
      }
      const keyboardDidHide = Keyboard.addListener('keyboardDidHide', handleKeyboardDidHide)
      return () => keyboardDidHide.remove()
    }, [stableOnChanged])

    useEffect(() => {
      if (value === text) return
      setText(value)
      textRef.current = value
    }, [value])

    const handleSetText = useCallback((nextText: string) => {
      setText(nextText)
      textRef.current = nextText
      onValueChange?.(nextText)
      onEdited?.()
    }, [onEdited, onValueChange])

    return (
      <View style={[styles.container, compact && styles.compactContainer]}>
        {compact ? null : (
          <Text style={styles.label} size={14}>
            {label}
          </Text>
        )}
        <View style={compact ? styles.compactInput : undefined}>
          {compact ? <View style={styles.prefix}>{prefix}</View> : null}
          <Input
            value={text}
            ref={inputRef}
            onChangeText={handleSetText}
            {...props}
            style={StyleSheet.compose(
              { ...styles.input, backgroundColor: theme['c-primary-input-background'], borderColor: ak.border },
              props.style
            )}
            onBlur={saveValue}
          />
        </View>
        {onClear && clearLabel && value ? <Pressable onPress={onClear}>
          <Text size={14}>{clearLabel}</Text>
        </Pressable> : null}
      </View>
    )
  }
)

const styles = StyleSheet.create({
  container: {
    paddingLeft: 16,
    marginBottom: 15,
  },
  compactContainer: {
    paddingLeft: 0,
    marginBottom: 7,
  },
  label: {
    marginBottom: 2,
  },
  compactInput: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  prefix: {
    width: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    backgroundColor: 'rgba(0,0,0,0.2)',
    flexGrow: 1,
    flexShrink: 1,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 300,
  },
})
