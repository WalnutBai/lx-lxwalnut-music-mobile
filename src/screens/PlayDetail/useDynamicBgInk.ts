import { useSettingValue } from '@/store/setting/hook'
import usePlainBlurBackground from './usePlainBlurBackground'

const INK_ON_DARK = '#ffffff'

export default function useDynamicBgInk(_at = 0.7): string | undefined {
  const bgDynamic = useSettingValue('playDetail.bgDynamic')
  const isPlainBlurBackground = usePlainBlurBackground()
  return bgDynamic === false || isPlainBlurBackground ? undefined : INK_ON_DARK
}
