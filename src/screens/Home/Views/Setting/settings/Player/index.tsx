import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'

import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import FailureStrategy from './FailureStrategy'
import IsEnableAutoToggleSource from './IsEnableAutoToggleSource'
import IsLyricBold from './IsLyricBold'
import IsS2T from './IsS2T'
import IsShowBluetoothLyric from './IsShowBluetoothLyric'
import IsShowLyricRoma from './IsShowLyricRoma'
import IsShowLyricTranslation from './IsShowLyricTranslation'
import LiquidGlassSettings from './LiquidGlassSettings'
import PlayerSwitch from './PlayerSwitch'
import QualityRows, { useQualityRowCount } from './QualityRows'
import RequestTimeout from './RequestTimeout'
import ToggleSourceMaxRetry from './ToggleSourceMaxRetry'
import IsEnableBuiltinAm from './IsEnableBuiltinAm'

export const PlayerStyleSettings = () => {
  const t = useI18n()
  const qualityRowCount = useQualityRowCount()

  return (
    <>
      <EnterBlock>
        <Section
          title={t('setting_player_group_playback')}
        index="01"
        count={7}
        sectionId="player_playback"
        defaultExpanded
      >
        <PlayerSwitch
          settingKey="player.isEnableWordByWordLyric"
          labelKey="setting_basic_word_by_word_lyric"
        />
        <IsShowLyricTranslation />
        <IsShowLyricRoma />
        <IsLyricBold />
        <IsS2T />
        <PlayerSwitch
          settingKey="playDetail.isKeepAwake"
          labelKey="setting_basic_play_detail_keep_awake"
        />
          <IsShowBluetoothLyric last />
        </Section>
      </EnterBlock>

      <EnterBlock>
        <Section
          title={t('setting_player_group_quality')}
        index="02"
        count={qualityRowCount}
        sectionId="player_quality"
        defaultExpanded
      >
          <QualityRows />
        </Section>
      </EnterBlock>
    </>
  )
}

export const PlayerStrategySettings = () => {
  const t = useI18n()
  const showLiquidGlass = useSettingValue('debug.showLiquidGlass') === true

  return (
    <EnterBlock>
      <Section
        title={t('setting_player_group_misc')}
        index="04"
        count={5}
        sectionId="player_other"
      >
        <IsEnableAutoToggleSource />
        <ToggleSourceMaxRetry />
        <RequestTimeout />
        <FailureStrategy />
        {showLiquidGlass ? <LiquidGlassSettings /> : null}
      </Section>
    </EnterBlock>
  )
}

export const BuiltinAmSettings = () => {
  const visible = useSettingValue('player.showBuiltinAmSwitch')
  if (!visible) return null
  return (
    <Section title="AM 接口" showTitle>
      <IsEnableBuiltinAm />
    </Section>
  )
}
