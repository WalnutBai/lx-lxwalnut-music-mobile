import { useRef } from 'react'
import { View } from 'react-native'
import TimeoutExitEditModal, {
  type TimeoutExitEditModalType,
  useTimeInfo,
} from '@/components/TimeoutExitEditModal'
import { useTimeoutExitTimeInfo } from '@/core/player/timeoutExit'
import { showEqualizerPopup } from '@/screens/PlayDetail/components/EqualizerPopup'
import QuickModule from './QuickModule'

const formatTimer = (time: number) => {
  if (time < 0) return 'OFF'
  const minutes = Math.max(1, Math.ceil(time / 60000))
  return `${minutes} MIN`
}

const QuickActions = () => {
  const timerModalRef = useRef<TimeoutExitEditModalType>(null)
  const timerInfo = useTimeoutExitTimeInfo()
  const exitTimeInfo = useTimeInfo()

  const handleEqualizer = () => {
    showEqualizerPopup()
  }

  return (
    <>
      <View
        style={{ flexDirection: 'row', justifyContent: 'space-between' }}
        accessibilityRole="toolbar"
        accessibilityLabel="快捷操作"
      >
        <View style={{ width: '49%' }}>
          <QuickModule
            icon="slider"
            label="均衡器"
            en="equalizer"
            value="EQ"
            onPress={handleEqualizer}
            accessibilityLabel="均衡器"
          />
        </View>
        <View style={{ width: '49%' }}>
          <QuickModule
            icon="music_time"
            label="定时关闭"
            en="timer"
            value={formatTimer(timerInfo.time)}
            active={timerInfo.time >= 0}
            onPress={() => timerModalRef.current?.show()}
            accessibilityLabel={
              timerInfo.time >= 0
                ? `定时关闭，剩余 ${formatTimer(timerInfo.time)}`
                : '定时关闭，未开启'
            }
          />
        </View>
      </View>

      <TimeoutExitEditModal ref={timerModalRef} timeInfo={exitTimeInfo} />
    </>
  )
}

export default QuickActions
