import { memo } from 'react'
import SourceTest from '../Basic/SourceTest'
import ErrorBoundary from '@/components/common/ErrorBoundary'

export default memo(() => {
  return (
    <ErrorBoundary title="音源测试界面渲染失败">
      <SourceTest standalone />
    </ErrorBoundary>
  )
})
