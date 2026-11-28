import { useSettingValue } from '@/store/setting/hook'
import useOrientation from '@/hooks/useOrientation'

export default function usePlainBlurBackground(): boolean {
  const style = useSettingValue('playDetail.style.newUI')
  const orientation = useOrientation()
  return orientation === 'horizontal' && style === 'v3'
}
