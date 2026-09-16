import { memo } from 'react'
import { useI18n } from '@/lang'

import Section from '../../components/Section'
import IsEnableWordByWordLyric from '../Basic/IsEnableWordByWordLyric'
import IsSwipeToShowPlaylist from './IsSwipeToShowPlaylist'
import PlayHighQuality from './PlayHighQuality'
import IsHandleAudioFocus from './IsHandleAudioFocus'
import IsEnableAudioPreload from './IsEnableAudioPreload'
import IsAutoCleanPlayedList from './IsAutoCleanPlayedList'
import IsShowBluetoothLyric from './IsShowBluetoothLyric'
import IsShowLyricTranslation from './IsShowLyricTranslation'
import IsShowLyricRoma from './IsShowLyricRoma'
import IsS2T from './IsS2T'
import IsEnableAutoToggleSource from './IsEnableAutoToggleSource'
import ToggleSourceMaxRetry from './ToggleSourceMaxRetry'
import RequestTimeout from './RequestTimeout'
import IsEnableFailureStrategy from './IsEnableFailureStrategy'
import FailureStrategy from './FailureStrategy'
import IsEnableCacheValidation from './IsEnableCacheValidation'
import PlayerLayoutSettings from '../PlayerLayoutSettings'
import IsPlayDetailKeepAwake from '../Basic/IsPlayDetailKeepAwake'

export const PlayerStyleSettings = () => {
  const t = useI18n()
  return (
    <Section title={t('setting_player')} sectionId="setting_player">
      <IsPlayDetailKeepAwake />
      <IsEnableWordByWordLyric />
      <IsShowBluetoothLyric />
      <IsEnableAudioPreload />
      <IsEnableCacheValidation />
      <IsAutoCleanPlayedList />
      <IsSwipeToShowPlaylist />
      <IsShowLyricTranslation />
      <IsShowLyricRoma />
      <IsS2T />
      <IsHandleAudioFocus />
      <PlayHighQuality />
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
