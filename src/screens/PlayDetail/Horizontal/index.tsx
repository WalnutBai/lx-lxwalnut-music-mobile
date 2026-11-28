import { memo } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import StyleOne from './StyleOne'
import StyleTwo from './StyleTwo'

export default memo(({ componentId }: { componentId: string }) => {
  const style = useSettingValue('playDetail.style.newUI')
  return style === 'v1' || style === false ? (
    <StyleOne componentId={componentId} />
  ) : (
    <StyleTwo componentId={componentId} />
  )
})
