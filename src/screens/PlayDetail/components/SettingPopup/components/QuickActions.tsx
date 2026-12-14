import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import TimeoutExitEditModal, {
  type TimeoutExitEditModalType,
  useTimeInfo,
} from '@/components/TimeoutExitEditModal'
import { useTimeoutExitTimeInfo } from '@/core/player/timeoutExit'
import { showEqualizerPopup } from '@/screens/PlayDetail/components/EqualizerPopup'
import { useI18n } from '@/lang'
import { getEqEnabled, loadEqConfig, subscribeEqConfig } from '@/utils/equalizer'
import { formatClock } from '@/components/TimeoutExitEditModal/Clock'
import QuickModule from './QuickModule'

const formatTimer = (time: number) => (time < 0 ? '关' : formatClock(time))

const QuickActions = () => {
  const t = useI18n()
  const timerModalRef = useRef<TimeoutExitEditModalType>(null)
  const timerInfo = useTimeoutExitTimeInfo()
  const exitTimeInfo = useTimeInfo()
  const [eqEnabled, setEqEnabled] = useState(getEqEnabled)

  useEffect(() => {
    const sync = () => setEqEnabled(getEqEnabled())
    const off = subscribeEqConfig(sync)
    void loadEqConfig()
      .then(sync)
      .catch(() => {})
    return off
  }, [])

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
        <QuickModule
          icon="slider"
          label={equalizerLabel}
          value={eqEnabled ? '开' : '关'}
          active={eqEnabled}
          onPress={handleEqualizer}
        />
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
