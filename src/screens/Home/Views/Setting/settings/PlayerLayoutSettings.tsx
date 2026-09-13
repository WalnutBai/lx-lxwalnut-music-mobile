import { memo } from 'react'
import { View } from 'react-native'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import Section from '@/screens/Home/Views/Setting/components/Section'
import SubTitle from '@/screens/Home/Views/Setting/components/SubTitle'
import CheckBoxItem from '@/screens/Home/Views/Setting/components/CheckBoxItem'
import Text from '@/components/common/Text'
import IsOldPlayerStyle from './IsOldPlayerStyle'

type PlayDetailStyle = 'v1' | 'v2' | 'v3'

const STYLE_OPTIONS = [
  {
    value: 'v1',
    labelKey: 'play_detail_setting_style_v1',
    descKey: 'play_detail_setting_style_v1_desc',
  },
  {
    value: 'v2',
    labelKey: 'play_detail_setting_style_v2',
    descKey: 'play_detail_setting_style_v2_desc',
  },
  {
    value: 'v3',
    labelKey: 'play_detail_setting_style_v3',
    descKey: 'play_detail_setting_style_v3_desc',
  },
] satisfies ReadonlyArray<{
  value: PlayDetailStyle
  labelKey: keyof Message
  descKey: keyof Message
}>

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const style = useSettingValue('playDetail.style.newUI')
  const isShowQuality = useSettingValue('playDetail.isShowQuality')
  const isShowSource = useSettingValue('playDetail.isShowSource')
  const isCoverSpin = useSettingValue('playDetail.isCoverSpin')
  const isCoverCircular = useSettingValue('player.isCoverCircular')
  const currentStyle: PlayDetailStyle =
    style === true ? 'v2' : style === false ? 'v1' : style === 'v1' || style === 'v3' ? style : 'v2'

  return (
    <Section title={t('setting_player_layout')} sectionId="setting_player_layout">
      <View style={styles.content}>
        <SubTitle title={t('play_detail_setting_style')}>
          <View style={styles.styleOptions}>
            {STYLE_OPTIONS.map((option) => (
              <CheckBoxItem
                key={option.value}
                check={currentStyle === option.value}
                onChange={() => updateSetting({ 'playDetail.style.newUI': option.value })}
              >
                <View style={styles.optionText}>
                  <Text>{t(option.labelKey)}</Text>
                  <Text size={12} color={theme['c-font-label']}>
                    {t(option.descKey)}
                  </Text>
                </View>
              </CheckBoxItem>
            ))}
          </View>
        </SubTitle>
        <IsOldPlayerStyle />
        <CheckBoxItem
          check={isShowQuality}
          label={t('play_detail_setting_show_quality')}
          onChange={(value) => updateSetting({ 'playDetail.isShowQuality': value })}
        />
        <CheckBoxItem
          check={isShowSource}
          label={t('play_detail_setting_show_source')}
          onChange={(value) => updateSetting({ 'playDetail.isShowSource': value })}
        />
        <CheckBoxItem
          check={isCoverSpin}
          label={t('play_detail_setting_cover_spin')}
          onChange={(value) => updateSetting({ 'playDetail.isCoverSpin': value })}
        />
        <CheckBoxItem
          check={isCoverCircular}
          label={t('setting_player_cover_circular')}
          onChange={(value) => updateSetting({ 'player.isCoverCircular': value })}
        />
      </View>
    </Section>
  )
})

const styles = createStyle({
  content: { gap: 5 },
  styleOptions: { gap: 8 },
  optionText: { flexShrink: 1, gap: 2 },
})
