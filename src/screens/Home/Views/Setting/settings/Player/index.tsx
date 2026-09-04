import { memo } from 'react'

import Section from '../../components/Section'
import IsOldPlayerStyle from '../Basic/IsOldPlayerStyle'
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
import IsEnableFailureStrategy from './IsEnableFailureStrategy'
import FailureStrategy from './FailureStrategy'
import IsEnableCacheValidation from './IsEnableCacheValidation'
import PlayerLayoutSettings from '../PlayerLayoutSettings'
import IsPlayDetailKeepAwake from '../Basic/IsPlayDetailKeepAwake'

export const PlayerStyleSettings = () => (
  <Section title="播放设置" sectionId="setting_player">
    <IsPlayDetailKeepAwake />
    <IsEnableWordByWordLyric />
    <IsShowBluetoothLyric />
    <IsEnableAudioPreload />
    <IsEnableCacheValidation />
    <IsAutoCleanPlayedList />
    <IsOldPlayerStyle />
    <IsSwipeToShowPlaylist />
    <IsShowLyricTranslation />
    <IsShowLyricRoma />
    <IsS2T />
    <IsHandleAudioFocus />
    <PlayHighQuality />
  </Section>
)

export const PlayerStrategySettings = () => (
  <Section title="播放策略" sectionId="setting_play_strategy">
    <IsEnableFailureStrategy />
    <IsEnableAutoToggleSource />
    <ToggleSourceMaxRetry />
    <FailureStrategy />
  </Section>
)

export default memo(() => (
  <>
    <PlayerStyleSettings />
    <PlayerLayoutSettings />
    <PlayerStrategySettings />
  </>
))
