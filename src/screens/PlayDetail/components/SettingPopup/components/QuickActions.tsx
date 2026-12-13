import { useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import TimeoutExitEditModal, {
  type TimeoutExitEditModalType,
  useTimeInfo,
} from '@/components/TimeoutExitEditModal'
import { useTimeoutExitTimeInfo } from '@/core/player/timeoutExit'
import { showEqualizerPopup } from '@/screens/PlayDetail/components/EqualizerPopup'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { useI18n } from '@/lang'
import QuickModule from './QuickModule'

const formatTimer = (time: number) => {
  if (time < 0) return 'OFF'
  const minutes = Math.max(1, Math.ceil(time / 60000))
  return `${minutes} MIN`
}

const QuickActions = () => {
  const t = useI18n()
  const { ak } = useAk()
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
      <View
        style={{
          flexDirection: 'row',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ak.border,
          borderRadius: 0,
        }}
        accessibilityRole="toolbar"
        accessibilityLabel={equalizerLabel}
      >
        <QuickModule
          icon="slider"
          label={equalizerLabel}
          labelEn="equalizer"
          value="EQ"
          onPress={handleEqualizer}
        />
        <View style={{ width: StyleSheet.hairlineWidth, backgroundColor: ak.border }} />
        <QuickModule
          icon="music_time"
          label={timerLabel}
          labelEn="timer"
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
