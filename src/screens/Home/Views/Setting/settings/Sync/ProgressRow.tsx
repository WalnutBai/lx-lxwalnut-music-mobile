import { memo } from 'react'
import { View } from 'react-native'

import Text from '@/components/common/Text'
import { AkButton, useAk } from '../../prts'

interface Props {
  label: string
  info?: string
  actionLabel?: string
  disabled?: boolean
  onPress?: () => void
}

export default memo(({ label, info, actionLabel, disabled, onPress }: Props) => {
  const { ak, s } = useAk()
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text color={ak.fg} style={{ flexShrink: 1 }}>{label}</Text>
        {actionLabel ? (
          <AkButton variant="ghost" size="sm" disabled={disabled} onPress={onPress}>
            {actionLabel}
          </AkButton>
        ) : null}
      </View>
      {info ? <Text size={11} color={ak.fgSecondary} style={{ paddingHorizontal: s(2) }}>{info}</Text> : null}
    </View>
  )
})
