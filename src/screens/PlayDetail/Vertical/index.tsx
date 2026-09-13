import { memo } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import StyleOne from './StyleOne'
import StyleTwo from './StyleTwo'
import StyleThree from './StyleThree'

export default memo(({ componentId }: { componentId: string }) => {
  const style = useSettingValue('playDetail.style.newUI')
  if (style === 'v3') return <StyleThree componentId={componentId} />
  return style === 'v2' || style === true ? (
    <StyleTwo componentId={componentId} />
  ) : (
    <StyleOne componentId={componentId} />
  )
})
