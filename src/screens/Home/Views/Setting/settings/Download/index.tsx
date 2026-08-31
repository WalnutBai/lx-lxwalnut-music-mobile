import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import Section from '../../components/Section'
import FileNameFormat from './FileNameFormat'
import ConcurrentCount from './ConcurrentCount'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import SubTitle from '../../components/SubTitle'
import DownloadPath from '@/screens/Home/Views/Setting/settings/Download/DownloadPath'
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

const OPTION_ROWS: Array<
  Array<{ key: DownloadOptionKey; label: keyof Message; requires?: DownloadOptionKey }>
> = [
  [
    { key: 'download.writeMetadata', label: 'setting_download_write_metadata' },
    {
      key: 'download.writeAlias',
      label: 'setting_download_write_alias',
      requires: 'download.writeMetadata',
    },
  ],
  [
    { key: 'download.writeLyric', label: 'setting_download_write_lyric' },
    { key: 'download.writeRomaLyric', label: 'setting_download_write_roma_lyric' },
  ],
  [
    { key: 'download.writeEmbedLyric', label: 'setting_download_write_embed_lyric' },
    { key: 'download.writePicture', label: 'setting_download_write_picture' },
  ],
]

export default memo(() => {
  const t = useI18n()
  const setting = useSetting()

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
          {OPTION_ROWS.map((row) => (
            <View key={row[0].key} style={styles.optionRow}>
              {row.map((option) => (
                <View key={option.key} style={styles.option}>
                  <CheckBox
                    check={setting[option.key]}
                    disabled={option.requires != null && !setting[option.requires]}
                    onChange={(check) =>
                      updateSetting({ [option.key]: check } as Partial<LX.AppSetting>)
                    }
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
    alignItems: 'center',
  },
  option: {
    flex: 1,
    minWidth: 0,
  },
  optionLabel: {
    flexShrink: 1,
  },
})
