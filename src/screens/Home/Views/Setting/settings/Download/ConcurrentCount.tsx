import { memo, useEffect, useMemo } from 'react'

import SelectRow from '../../components/SelectRow'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'

const MAX_COUNT = 3
const MIN_COUNT = 1

export default memo(() => {
  const t = useI18n()
  const concurrentCount = useSettingValue('download.concurrentCount')

  const options = useMemo(() => {
    const result: { id: string; label: string }[] = []
    for (let i = MIN_COUNT; i <= MAX_COUNT; i++) {
      result.push({ id: String(i), label: String(i) })
    }
    return result
  }, [])

  useEffect(() => {
    const clamped = Math.min(Math.max(concurrentCount, MIN_COUNT), MAX_COUNT)
    if (clamped !== concurrentCount) updateSetting({ 'download.concurrentCount': clamped })
  }, [concurrentCount])

  return (
    <SelectRow
      label={t('setting_download_concurrent_count')}
      options={options}
      activeId={String(Math.min(Math.max(concurrentCount, MIN_COUNT), MAX_COUNT))}
      onSelect={(id) => {
        updateSetting({ 'download.concurrentCount': Number(id) })
      }}
    />
  )
})
