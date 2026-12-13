import { Fragment, isValidElement, type ReactNode } from 'react'

import Text from '@/components/common/Text'

/*
  React Native throws "Text strings must be rendered within a <Text> component"
  when a bare string or number reaches a layout node. Container components accept
  arbitrary children, so funnel them through here before rendering.
*/
export const safeChildren = (children: ReactNode): ReactNode => {
  if (children == null || typeof children === 'boolean') return null
  if (typeof children === 'string' || typeof children === 'number') {
    return <Text>{String(children)}</Text>
  }
  if (Array.isArray(children)) {
    return children.map((child, index) =>
      isValidElement(child) ? child : <Fragment key={index}>{safeChildren(child)}</Fragment>
    )
  }
  return children
}
