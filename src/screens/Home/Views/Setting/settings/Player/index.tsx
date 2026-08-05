import { memo } from 'react'

import Section from '../../components/Section'
import IsSavePlayTime from './IsSavePlayTime'
import IsCoverCircular from './IsCoverCircular'
import IsOldPlayerStyle from '../Basic/IsOldPlayerStyle'
import IsSwipeToShowPlaylist from './IsSwipeToShowPlaylist'
import PlayHighQuality from './PlayHighQuality'
import IsHandleAudioFocus from './IsHandleAudioFocus'
import IsEnableAudioPreload from './IsEnableAudioPreload'
import IsAutoCleanPlayedList from './IsAutoCleanPlayedList'
import IsShowBluetoothLyric from './IsShowBluetoothLyric'
import IsShowNotificationImage from './IsShowNotificationImage'
import IsShowLyricTranslation from './IsShowLyricTranslation'
import IsShowLyricRoma from './IsShowLyricRoma'
import IsS2T from './IsS2T'
import MaxCache from './MaxCache'
import IsEnableAutoToggleSource from './IsEnableAutoToggleSource'
import ToggleSourceMaxRetry from './ToggleSourceMaxRetry'
import IsEnableFailureStrategy from './IsEnableFailureStrategy'
import FailureStrategy from './FailureStrategy'
import IsEnableCacheValidation from './IsEnableCacheValidation'
import { useI18n } from '@/lang'

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_player')} sectionId="setting_player">
      <IsCoverCircular />
      <IsOldPlayerStyle />
      <IsS2T />
      <IsSavePlayTime />
      <IsEnableCacheValidation />
      <IsSwipeToShowPlaylist />
      <IsAutoCleanPlayedList />
      <IsHandleAudioFocus />
      <IsEnableAudioPreload />
      <IsShowBluetoothLyric />
      <IsShowLyricTranslation />
      <IsShowLyricRoma />
      <MaxCache />
      <IsEnableAutoToggleSource />
      <ToggleSourceMaxRetry />
      <IsEnableFailureStrategy />
      <FailureStrategy />
      <PlayHighQuality />
    </Section>
  )
})
