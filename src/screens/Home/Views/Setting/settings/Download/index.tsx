import { memo } from 'react'

import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { useSetting } from '@/store/setting/hook'
import ConcurrentCount from './ConcurrentCount'
import DownloadPath from './DownloadPath'
import FileNameFormat from './FileNameFormat'
import QualityBySource from '../../components/QualityBySource'
import ToggleRow from '../Basic/ToggleRow'

type DownloadOptionKey =
  | 'download.writeMetadata'
  | 'download.writeAlias'
  | 'download.writeLyric'
  | 'download.writeRomaLyric'
  | 'download.writeEmbedLyric'
  | 'download.writePicture'

const TAG_OPTIONS: Array<{
  key: DownloadOptionKey
  label: keyof Message
  requires?: DownloadOptionKey
}> = [
  { key: 'download.writeMetadata', label: 'setting_download_write_metadata' },
  {
    key: 'download.writeAlias',
    label: 'setting_download_write_alias',
    requires: 'download.writeMetadata',
  },
  { key: 'download.writePicture', label: 'setting_download_write_picture' },
  { key: 'download.writeLyric', label: 'setting_download_write_lyric' },
  { key: 'download.writeEmbedLyric', label: 'setting_download_write_embed_lyric' },
  { key: 'download.writeRomaLyric', label: 'setting_download_write_roma_lyric' },
]

const ROW_COUNT = 4 + TAG_OPTIONS.length

export default memo(() => {
  const t = useI18n()
  const setting = useSetting()

  return (
    <EnterBlock>
      <Section
        title={t('setting_download')}
        titleEn="DOWNLOAD"
        index="01"
        count={ROW_COUNT}
        sectionId="setting_download"
      >
        <ConcurrentCount />
        <DownloadPath />
        <QualityBySource kind="download" />
        <FileNameFormat />
        {TAG_OPTIONS.map((option, index) => (
          <ToggleRow
            key={option.key}
            settingKey={option.key}
            label={t(option.label)}
            last={index === TAG_OPTIONS.length - 1}
            disabled={option.requires != null && !setting[option.requires]}
          />
        ))}
      </Section>
    </EnterBlock>
  )
})
