import { memo } from 'react'
import { View } from 'react-native'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { createStyle } from '@/utils/tools'
import Section from '@/screens/Home/Views/Setting/components/Section'
import CheckBoxItem from '@/screens/Home/Views/Setting/components/CheckBoxItem'
import IsOldPlayerStyle from './IsOldPlayerStyle'

export default memo(() => {
  const t = useI18n()
  const isNewUI = useSettingValue('playDetail.style.newUI')
  const isShowQuality = useSettingValue('playDetail.isShowQuality')
  const isShowSource = useSettingValue('playDetail.isShowSource')
  const isCoverSpin = useSettingValue('playDetail.isCoverSpin')
  const isCoverCircular = useSettingValue('player.isCoverCircular')

  return (
    <Section title={t('setting_player_layout')} sectionId="setting_player_layout">
      <View style={styles.content}>
        <IsOldPlayerStyle />
        <CheckBoxItem
          check={isNewUI}
          label={t('play_detail_setting_new_ui')}
          onChange={(value) => updateSetting({ 'playDetail.style.newUI': value })}
        />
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
  content: {
    gap: 5,
  },
})
