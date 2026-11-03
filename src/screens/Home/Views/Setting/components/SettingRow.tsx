import { memo } from 'react'

import { Pressable, View } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'

interface SettingRowProps {
  label: string
  desc?: string
  right?: React.ReactNode
  onPress?: () => void
  disabled?: boolean
  last?: boolean
}

export default memo(({ label, desc, right, onPress, disabled = false }: SettingRowProps) => {
  const theme = useTheme()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  /*
    2026-11-03 用户要求：设置里的行**不要水波纹（涟漪）**，统一成「按下整行轻微变暗」这种
    普通反馈 —— 与「在线平台功能显示」那些行（`TouchableOpacity activeOpacity`）一致。
    原来这里是 `android_ripple`，点一下会从手指处扩散一圈主色，观感和其它行不统一。
  */
  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        {
          minHeight: s(44),
          paddingHorizontal: s(16),
          paddingVertical: s(8),
          opacity: disabled ? 0.5 : pressed ? 0.55 : 1,
        },
      ]}
      onPress={onPress}
      disabled={disabled || !onPress}
    >
      <View style={{ flex: 1, marginRight: s(10) }}>
        <Text color={theme['c-font']}>{label}</Text>
        {desc ? (
          <Text style={{ marginTop: s(2) }} size={12} color={theme['c-font-label']}>
            {desc}
          </Text>
        ) : null}
      </View>
      {right}
    </Pressable>
  )
})

const styles = createStyle({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
})
