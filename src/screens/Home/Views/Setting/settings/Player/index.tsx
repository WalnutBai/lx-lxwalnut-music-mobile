import { memo } from 'react'
import { useI18n } from '@/lang'

import Section from '../../components/Section'
import IsEnableWordByWordLyric from '../Basic/IsEnableWordByWordLyric'
import IsShowBluetoothLyric from './IsShowBluetoothLyric'
import IsPlayDetailKeepAwake from '../Basic/IsPlayDetailKeepAwake'
import IsEnableAudioPreload from './IsEnableAudioPreload'
import IsEnableCacheValidation from './IsEnableCacheValidation'
import IsAutoCleanPlayedList from './IsAutoCleanPlayedList'
import IsSwipeToShowPlaylist from './IsSwipeToShowPlaylist'
import IsHandleAudioFocus from './IsHandleAudioFocus'
import IsShowLyricTranslation from './IsShowLyricTranslation'
import IsShowLyricRoma from './IsShowLyricRoma'
import IsLyricBold from './IsLyricBold'
import PlayHighQuality from './PlayHighQuality'
import LiquidGlassSettings from './LiquidGlassSettings'
import IsS2T from './IsS2T'
import IsEnableAutoToggleSource from './IsEnableAutoToggleSource'
import ToggleSourceMaxRetry from './ToggleSourceMaxRetry'
import RequestTimeout from './RequestTimeout'
import IsEnableFailureStrategy from './IsEnableFailureStrategy'
import FailureStrategy from './FailureStrategy'
import PlayerLayoutSettings from '../PlayerLayoutSettings'

export const PlayerStyleSettings = () => {
  const t = useI18n()
  return (
    <Section title={t('setting_player')} sectionId="setting_player">
      <IsEnableWordByWordLyric />
      <IsEnableAudioPreload />
      <IsEnableCacheValidation />
      <IsShowBluetoothLyric />
      <IsPlayDetailKeepAwake />
      <IsAutoCleanPlayedList />
      <IsSwipeToShowPlaylist />
      <IsHandleAudioFocus />
      <IsShowLyricTranslation />
      <IsShowLyricRoma />
      <IsLyricBold />
      <IsS2T />
      <PlayHighQuality />
      <LiquidGlassSettings />
    </Section>
  )
}

export const PlayerStrategySettings = () => {
  const t = useI18n()
  return (
    <Section title={t('setting_play_strategy')} sectionId="setting_play_strategy">
      <IsEnableFailureStrategy />
      <RequestTimeout />
      <IsEnableAutoToggleSource />
      <ToggleSourceMaxRetry />
      <FailureStrategy />
    </Section>
  )
}

export default memo(() => (
  <>
    <PlayerStyleSettings />
    <PlayerLayoutSettings />
    <PlayerStrategySettings />
  </>
))
