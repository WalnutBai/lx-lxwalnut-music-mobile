import { memo, useMemo } from 'react'

import SelectRow from '../../components/SelectRow'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

const setdownloadFileNameFormat = (type: LX.DownloadFileNameFormat) => {
  updateSetting({ 'download.fileName': type })
}

export default memo(() => {
  const t = useI18n()
  const downloadFileNameFormat = useSettingValue('download.fileName')

  const options = useMemo(() => {
    const base: { id: string; label: string }[] = [
      { id: '歌名 - 歌手', label: t('setting_download_filename_format_1') },
      { id: '歌手 - 歌名', label: t('setting_download_filename_format_2') },
      { id: '歌名', label: t('setting_download_filename_format_3') },
    ]
    if (!base.some((item) => item.id === downloadFileNameFormat)) {
      base.push({ id: downloadFileNameFormat, label: downloadFileNameFormat })
    }
    return base
  }, [t, downloadFileNameFormat])

  return (
    <SelectRow
      label={t('setting_download_filename_label')}
      options={options}
      activeId={downloadFileNameFormat}
      onSelect={(id) => {
        setdownloadFileNameFormat(id as LX.DownloadFileNameFormat)
      }}
    />
  )
})
