import { memo, type ReactNode } from 'react'

import { safeChildren } from '@/utils/safeChildren'
import AkPanel from '../../prts/AkPanel'

interface Props {
  title: string
  titleEn?: string
  index?: string
  count?: number | string
  sectionId?: string
  right?: ReactNode
  children?: ReactNode
}

export default memo(({ children, ...rest }: Props) => (
  <AkPanel {...rest}>{safeChildren(children)}</AkPanel>
))
