import { memo } from 'react'
import SourceTest from '../Basic/SourceTest'
import ErrorBoundary from '@/components/common/ErrorBoundary'
import { useI18n } from '@/lang'

export default memo(() => {
  const t = useI18n()
  return (
    <ErrorBoundary title={t('setting_basic_source_test_render_failed')}>
      <SourceTest standalone />
    </ErrorBoundary>
  )
})
