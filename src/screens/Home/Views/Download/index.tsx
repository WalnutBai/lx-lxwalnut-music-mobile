import { memo } from 'react'

import DownloadManager from '@/screens/DownloadManager'
import { HeaderActions } from '@/screens/DownloadManager/Header'
import PageTopBar from '@/screens/Home/Vertical/PageTopBar'
import { backToEntityNav } from '@/screens/Home/Vertical/v3BackNav'
import { useI18n } from '@/lang'

/**
 * 「下载」独立页（pager 侧栏页，2026-11-03）。
 *
 * 页头只有**一条**：`PageTopBar`（汉堡 + 「下载」标题 + 右侧搜索/排序/设置）。
 * 2026-11-03 用户反馈：之前 `DownloadManager` 自己也画了一条「下载 + 三按钮」的 Header，
 * 于是顶部出现两行标题、还多出一条深色底 —— 现在把动作按钮抽成 `HeaderActions` 交给
 * `PageTopBar`，`DownloadManager` 用 `renderTopBar` 接管页头、不再渲染自己的 Header。
 */
export default memo(({ onBack }: { onBack?: () => void } = {}) => {
  const t = useI18n()
  // screen 里由宿主传 pop；pager 里回上一个实体页
  const handleBack = onBack ?? backToEntityNav

  return (
    <DownloadManager
      embedded
      renderTopBar={(api) => (
        // 工具页：左上角是返回（回上一个实体页）
        <PageTopBar
          title={t('nav_download')}
          right={<HeaderActions {...api} />}
          onBack={handleBack}
        />
      )}
    />
  )
})
