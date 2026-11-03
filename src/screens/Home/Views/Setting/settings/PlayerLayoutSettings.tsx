import { memo, useMemo } from 'react'
import { View } from 'react-native'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { createStyle } from '@/utils/tools'
import Section from '@/screens/Home/Views/Setting/components/Section'
import SelectRow from '@/screens/Home/Views/Setting/components/SelectRow'
import CheckBoxItem from '@/screens/Home/Views/Setting/components/CheckBoxItem'
import IsOldPlayerStyle from './IsOldPlayerStyle'
import IsFixedBottomPlayer from './IsFixedBottomPlayer'
import FloatingPlayerPosition from './FloatingPlayerPosition'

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
  const style = useSettingValue('playDetail.style.newUI')
  const isShowQuality = useSettingValue('playDetail.isShowQuality')
  const isShowSource = useSettingValue('playDetail.isShowSource')
  const isCoverSpin = useSettingValue('playDetail.isCoverSpin')
  const isCoverCircular = useSettingValue('player.isCoverCircular')
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const currentStyle: PlayDetailStyle =
    style === 'v1' || style === false ? 'v1' : style === 'v3' ? 'v3' : 'v2'
  const selectStyle = (value: PlayDetailStyle) => {
    updateSetting({ 'playDetail.style.newUI': value, 'playDetail.bgDynamic': value === 'v3' })
  }

  const styleOptions = useMemo(
    () => STYLE_OPTIONS.map((option) => ({ id: option.value, label: t(option.labelKey) })),
    [t]
  )

  return (
    <Section title={t('setting_player_layout')} sectionId="setting_player_layout">
      <View style={styles.content}>
        {/* 整行可点（2026-11-03 统一交互：不再只有点右侧值才弹） */}
        <SelectRow
          label={t('play_detail_setting_style')}
          options={styleOptions}
          activeId={currentStyle}
          onSelect={(id) => selectStyle(id as PlayDetailStyle)}
          minWidth={150}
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
        <IsOldPlayerStyle />
        <IsFixedBottomPlayer />
        {isFixedBottomPlayer ? null : <FloatingPlayerPosition />}
      </View>
    </Section>
  )
})

const styles = createStyle({
  content: { gap: 5 },
})
