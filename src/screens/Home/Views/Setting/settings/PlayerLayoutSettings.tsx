import { memo } from 'react'
import { View } from 'react-native'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import Section from '@/screens/Home/Views/Setting/components/Section'
import SubTitle from '@/screens/Home/Views/Setting/components/SubTitle'
import CheckBoxItem from '@/screens/Home/Views/Setting/components/CheckBoxItem'
import Text from '@/components/common/Text'
import IsOldPlayerStyle from './IsOldPlayerStyle'
import IsFixedBottomPlayer from './IsFixedBottomPlayer'
import FloatingPlayerPosition from './FloatingPlayerPosition'

type PlayDetailStyle = 'v1' | 'v2'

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
  // 固定布局下悬浮位置调节没有意义，隐藏
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  // 自定义 children 的字体接入阻尼页缩放（见 getPageScaleSoft）：
  // 手机 k=1 与原全局 Text 同值，大屏突破 1.3 封顶与 label 一致
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const st = (v: number) => Math.round(setSpText(v) * k)
  const currentStyle: PlayDetailStyle =
    style === true || style === 'v3' ? 'v2' : style === false ? 'v1' : style === 'v1' ? 'v1' : 'v2'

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
                  <Text style={{ fontSize: st(15) }}>{t(option.labelKey)}</Text>
                  <Text size={12} color={theme['c-font-label']} style={{ fontSize: st(12) }}>
                    {t(option.descKey)}
                  </Text>
                </View>
              </CheckBoxItem>
            ))}
          </View>
        </SubTitle>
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
  styleOptions: { gap: 8 },
  optionText: { flexShrink: 1, gap: 2 },
})
