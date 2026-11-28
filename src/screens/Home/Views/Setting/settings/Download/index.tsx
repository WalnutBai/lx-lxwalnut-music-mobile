import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import Section from '../../components/Section'
import FileNameFormat from './FileNameFormat'
import ConcurrentCount from './ConcurrentCount'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import SubTitle from '../../components/SubTitle'
import DownloadPath from './DownloadPath'
import QualityBySource from '../../components/QualityBySource'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useSetting } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'

type DownloadOptionKey =
  | 'download.writeMetadata'
  | 'download.writeAlias'
  | 'download.writeLyric'
  | 'download.writeRomaLyric'
  | 'download.writeEmbedLyric'
  | 'download.writePicture'

type DownloadOption = {
  key: DownloadOptionKey
  label: keyof Message
  requires?: DownloadOptionKey
}

const OPTION_COLUMNS: DownloadOption[][] = [
  [
    { key: 'download.writeMetadata', label: 'setting_download_write_metadata' },
    {
      key: 'download.writeAlias',
      label: 'setting_download_write_alias',
      requires: 'download.writeMetadata',
    },
    { key: 'download.writePicture', label: 'setting_download_write_picture' },
  ],
  [
    { key: 'download.writeRomaLyric', label: 'setting_download_write_roma_lyric' },
    { key: 'download.writeEmbedLyric', label: 'setting_download_write_embed_lyric' },
    { key: 'download.writeLyric', label: 'setting_download_write_lyric' },
  ],
]

export default memo(() => {
  const t = useI18n()
  const setting = useSetting()

  const renderOption = (option: DownloadOption) => (
    <View key={option.key} style={styles.option}>
      <CheckBox
        check={setting[option.key]}
        disabled={option.requires != null && !setting[option.requires]}
        onChange={(check) => updateSetting({ [option.key]: check } as Partial<LX.AppSetting>)}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={styles.optionLabel}
        >
          {t(option.label)}
        </Text>
      </CheckBox>
    </View>
  )

  return (
    <Section title={t('setting_download')} sectionId="setting_download">
      <ConcurrentCount />
      <DownloadPath />
      <SubTitle title="下载音质">
        <QualityBySource kind="download" />
      </SubTitle>
      <SubTitle title={t('setting_download_options_title')}>
        <View style={styles.options}>
          {OPTION_COLUMNS.map((column, index) => (
            <View key={index} style={styles.column}>
              {column.map(renderOption)}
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
    flexDirection: 'row',
    width: '100%',
  },
  column: {
    flex: 1,
    minWidth: 0,
  },
  option: {
    minWidth: 0,
    minHeight: 30,
    justifyContent: 'center',
  },
  optionLabel: {
    flexShrink: 1,
  },
})
