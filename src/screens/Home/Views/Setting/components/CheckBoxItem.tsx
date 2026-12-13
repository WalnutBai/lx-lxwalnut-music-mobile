import { memo, useCallback } from 'react'

import { Pressable, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { tipDialog } from '@/utils/tools'
import AkCheck from '../prts/AkCheck'
import { useAk } from '../prts/useAk'
import { AK_SHAPE } from '../prts/tokens'

export interface CheckBoxItemProps {
  check: boolean
  label?: string
  children?: React.ReactNode
  onChange: (check: boolean) => void
  disabled?: boolean
  need?: boolean
  size?: number
  marginRight?: number
  marginBottom?: number
  last?: boolean

  helpTitle?: string
  helpDesc?: string
}

export default memo(
  ({
    check,
    label,
    children,
    onChange,
    helpTitle,
    helpDesc,
    disabled = false,
    marginRight = 0,
    marginBottom = 0,
    size = 1,
    last = false,
  }: CheckBoxItemProps) => {
    const { ak, s } = useAk()

    const handleShowHelp = useCallback(() => {
      void tipDialog({
        title: helpTitle ?? '',
        message: helpDesc,
        btnText: global.i18n.t('understand'),
      })
    }, [helpTitle, helpDesc])

    const handlePress = useCallback(() => {
      if (disabled) return
      onChange(!check)
    }, [disabled, onChange, check])

    const hasHelp = Boolean(helpTitle ?? helpDesc)

    return (
      <Pressable
        onPress={handlePress}
        disabled={disabled}
        style={({ pressed }) => ({
          minHeight: s(AK_SHAPE.rowMinH),
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: s(12),
          paddingRight: s(12),
          paddingTop: s(10),
          paddingBottom: s(10),
          marginBottom: s(marginBottom),
          marginRight: s(marginRight),
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: ak.borderSubtle,
          backgroundColor: pressed && !disabled ? ak.accentSubtle : 'transparent',
          opacity: disabled ? 0.45 : 1,
        })}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: check, disabled }}
      >
        <AkCheck value={check} onChange={onChange} disabled={disabled} />
        <View style={{ flex: 1, marginLeft: s(10) }}>
          {label ? (
            <Text size={15 * size} color={ak.fg} style={{ lineHeight: s(15 * size) * 1.35 }}>
              {label}
            </Text>
          ) : (
            children
          )}
        </View>
        {hasHelp ? (
          <Pressable onPress={handleShowHelp} hitSlop={s(8)} style={{ paddingLeft: s(8) }}>
            <Icon rawSize={s(15)} name="help" color={ak.fgMuted} />
          </Pressable>
        ) : null}
      </Pressable>
    )
  }
)
