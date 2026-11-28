import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useBgPic } from '@/store/common/hook'
import useCoverLuminance from '@/utils/hooks/useCoverLuminance'
import usePlainBlurBackground from './usePlainBlurBackground'

const INK_ON_DARK = '#ffffff'

export default function usePlayerInk(): string | undefined {
  const bgDynamic = useSettingValue('playDetail.bgDynamic')
  const bgPic = useBgPic()
  const isPlainBlurBackground = usePlainBlurBackground()
  const coverInk = useCoverLuminance(bgPic)
  if (isPlainBlurBackground) return undefined
  return bgDynamic === true ? INK_ON_DARK : coverInk
}

export const usePlayerForeground = (): string => {
  const theme = useTheme()
  const ink = usePlayerInk()
  return ink ?? (theme.isDark ? theme['c-font'] : theme['c-primary'])
}
