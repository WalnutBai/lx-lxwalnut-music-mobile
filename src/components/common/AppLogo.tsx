import { memo } from 'react'
import { View, Image } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'

interface AppLogoProps {
  size?: number
}

const AppLogo = memo(({ size = 28 }: AppLogoProps) => {
  const theme = useTheme()
  const customPath = useSettingValue('common.customAppIconPath')
  const customTransform = useSettingValue('common.customAppIconTransform')

  if (customPath) {
    let style: any = {
      width: size,
      height: size,
      borderRadius: size * 0.2,
    }
    if (customTransform) {
      try {
        const rect = JSON.parse(customTransform) as {
          cx: number
          cy: number
          cw: number
          ch: number
        }
        const scale = size / Math.max(rect.cw, rect.ch)
        style.transform = [
          { translateX: -(rect.cx - rect.cw / 2) * scale },
          { translateY: -(rect.cy - rect.ch / 2) * scale },
          { scale },
        ]
      } catch {}
    }
    return (
      <View style={{ width: size, height: size, overflow: 'hidden', borderRadius: size * 0.2 }}>
        <Image
          source={{ uri: customPath }}
          style={{
            width: size,
            height: size,
            ...(customTransform
              ? { position: 'absolute', left: 0, top: 0, width: size * 2, height: size * 2 }
              : {}),
            ...(customTransform ? {} : { resizeMode: 'contain' }),
          }}
        />
      </View>
    )
  }

  return <Icon name="logo" color={theme['c-primary-dark-100-alpha-300']} size={size} />
})

export default AppLogo
