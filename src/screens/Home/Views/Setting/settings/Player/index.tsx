import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'

import Section from '../../components/Section'
import FailureStrategy from './FailureStrategy'
import IsEnableAudioPreload from './IsEnableAudioPreload'
import IsEnableAutoToggleSource from './IsEnableAutoToggleSource'
import IsEnableCacheValidation from './IsEnableCacheValidation'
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

export const PlayerStyleSettings = () => {
  const t = useI18n()
  const qualityRowCount = useQualityRowCount()

  return (
    <>
      <Section
        title={t('setting_player_group_playback')}
        titleEn="playback"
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

      <Section
        title={t('setting_player_group_quality')}
        titleEn="quality"
        index="02"
        count={qualityRowCount}
        sectionId="player_quality"
        defaultExpanded
      >
        <QualityRows />
        <IsEnableAudioPreload />
        <IsEnableCacheValidation />
        <PlayerSwitch
          settingKey="playDetail.isShowQuality"
          labelKey="play_detail_setting_show_quality"
        />
        <PlayerSwitch
          settingKey="playDetail.isShowSource"
          labelKey="play_detail_setting_show_source"
          last
        />
      </Section>
    </>
  )
}

export const PlayerStrategySettings = () => {
  const t = useI18n()
  const showLiquidGlass = useSettingValue('debug.showLiquidGlass') === true

  return (
    <Section
      title={t('setting_player_group_misc')}
      titleEn="misc"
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
  )
}
