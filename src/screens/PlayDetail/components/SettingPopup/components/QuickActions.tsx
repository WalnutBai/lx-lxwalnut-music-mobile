import { useRef } from 'react'
import { View } from 'react-native'
import TimeoutExitEditModal, {
  type TimeoutExitEditModalType,
  useTimeInfo,
} from '@/components/TimeoutExitEditModal'
import { useTimeoutExitTimeInfo } from '@/core/player/timeoutExit'
import { showEqualizerPopup } from '@/screens/PlayDetail/components/EqualizerPopup'
import { useI18n } from '@/lang'
import QuickModule from './QuickModule'

const formatTimer = (time: number) => {
  if (time < 0) return '关'
  const minutes = Math.max(1, Math.ceil(time / 60000))
  return `${minutes} 分`
}

const QuickActions = () => {
  const t = useI18n()
  const timerModalRef = useRef<TimeoutExitEditModalType>(null)
  const timerInfo = useTimeoutExitTimeInfo()
  const exitTimeInfo = useTimeInfo()

  const handleEqualizer = () => {
    showEqualizerPopup()
  }

  const equalizerLabel = t('setting_equalizer')
  const timerLabel = t('timeout_exit_title')
  const timerValue = formatTimer(timerInfo.time)
  const timerActive = timerInfo.time >= 0

  return (
    <>
      <View accessibilityRole="toolbar" accessibilityLabel={equalizerLabel}>
        <QuickModule icon="slider" label={equalizerLabel} value="开" onPress={handleEqualizer} />
        <QuickModule
          icon="music_time"
          label={timerLabel}
          value={timerValue}
          active={timerActive}
          onPress={() => timerModalRef.current?.show()}
          accessibilityLabel={timerActive ? `${timerLabel} · ${timerValue}` : timerLabel}
        />
      </View>

      <TimeoutExitEditModal ref={timerModalRef} timeInfo={exitTimeInfo} />
    </>
  )
}

export default QuickActions
