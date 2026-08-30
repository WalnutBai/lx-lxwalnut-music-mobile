import { memo } from 'react'

import Section from '../../components/Section'
import IsEnable from './IsEnable'
import IsWriteLyrics from './IsWriteLyrics'
import IsWriteRomaLyrics from './IsWriteRomaLyrics'
import IsWriteEmbedLyrics from './IsWriteEmbedLyrics'
import IsWriteTags from './IsWriteTags'
import IsWriteCover from './IsWriteCover'
import FileNameFormat from './FileNameFormat'
import ConcurrentCount from './ConcurrentCount'
import { useI18n } from '@/lang'
import SubTitle from '../../components/SubTitle'
import DownloadPath from "@/screens/Home/Views/Setting/settings/Download/DownloadPath.tsx";
import IsWriteAlias from "@/screens/Home/Views/Setting/settings/Download/IsWriteAlias.tsx";
import QualityBySource from '../../components/QualityBySource'

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_download')} sectionId="setting_download">
      {/*<IsEnable />*/}
      <ConcurrentCount />
      <DownloadPath />
      <SubTitle title="下载音质">
        <QualityBySource kind="download" />
      </SubTitle>
      <SubTitle title={t('setting_download_options_title')}>
        <IsWriteTags />
        <IsWriteAlias />
        <IsWriteLyrics />
        <IsWriteRomaLyrics />
        <IsWriteEmbedLyrics />
        <IsWriteCover />
      </SubTitle>
      <FileNameFormat />
    </Section>
  )
})
