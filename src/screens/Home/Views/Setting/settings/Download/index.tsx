import { memo, type ComponentType } from 'react'
import { StyleSheet, View } from 'react-native'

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
const OPTION_ROWS: ComponentType[][] = [
  [IsWriteTags, IsWriteAlias],
  [IsWriteLyrics, IsWriteRomaLyrics],
  [IsWriteEmbedLyrics, IsWriteCover],
]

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
        <View style={styles.options}>
          {OPTION_ROWS.map((row, rowIndex) => (
            <View key={rowIndex} style={styles.optionRow}>
              {row.map((Option, columnIndex) => (
                <View key={columnIndex} style={styles.option}>
                  <Option />
                </View>
              ))}
            </View>
          ))}
        </View>
      </SubTitle>
      <FileNameFormat />
    </Section>
  )
})
const styles = StyleSheet.create({
  options: {
    width: '100%',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  option: {
    flex: 1,
    minWidth: 0,
  }
})
