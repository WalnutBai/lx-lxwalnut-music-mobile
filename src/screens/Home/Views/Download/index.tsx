import { memo } from 'react'

import DownloadManager from '@/screens/DownloadManager'
import { HeaderActions } from '@/screens/DownloadManager/Header'
import PageTopBar from '@/screens/Home/Vertical/PageTopBar'
import { backToEntityNav } from '@/screens/Home/Vertical/v3BackNav'
import { useI18n } from '@/lang'

export default memo(({ onBack }: { onBack?: () => void } = {}) => {
  const t = useI18n()
  
  const handleBack = onBack ?? backToEntityNav

  return (
    <DownloadManager
      embedded
      renderTopBar={(api) => (
        
        <PageTopBar
          title={t('nav_download')}
          right={<HeaderActions {...api} />}
          onBack={handleBack}
        />
      )}
    />
  )
})
