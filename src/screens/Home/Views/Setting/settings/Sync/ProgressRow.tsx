import { memo } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { AkRow, useAk } from '../../prts'

interface Props {
  label: string
  labelEn?: string
  info?: string
  running?: boolean
  actionLabel?: string
  disabled?: boolean
  last?: boolean
  onPress?: () => void
}

export default memo(
  ({
    label,
    labelEn,
    info,
    running = false,
    actionLabel,
    disabled = false,
    last = false,
    onPress,
  }: Props) => {
    const theme = useTheme()
    const { s } = useAk()

    return (
      <AkRow
        label={label}
        labelEn={labelEn}
        last={last}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {info ? (
              <Text size={11} color={theme['c-font-label']} numberOfLines={1} style={{ marginRight: s(8) }}>
                {info}
              </Text>
            ) : null}
            {running ? <ActivityIndicator color={theme['c-primary']} size="small" /> : null}
            {actionLabel && !running ? (
              <Pressable
                onPress={disabled ? undefined : onPress}
                hitSlop={6}
                style={{
                  marginLeft: s(8),
                  paddingHorizontal: s(10),
                  paddingVertical: s(5),
                  borderWidth: s(1),
                  borderColor: disabled ? theme['c-border-background'] : theme['c-primary'],
                  opacity: disabled ? 0.5 : 1,
                }}
              >
                <Text size={11} color={disabled ? theme['c-font-label'] : theme['c-primary']}>
                  {actionLabel}
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
      />
    )
  }
)
