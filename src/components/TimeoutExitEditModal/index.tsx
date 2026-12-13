import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Dimensions, ScrollView, View } from 'react-native'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import Text from '@/components/common/Text'
import { AkButton, useAk } from '@/screens/Home/Views/Setting/prts'
import AkSwitch from '@/screens/Home/Views/Setting/prts/AkSwitch'
import PanelHeader from '@/screens/PlayDetail/components/SettingPopup/components/PanelHeader'
import { useWindowSize } from '@/utils/hooks'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import {
  cancelTimeoutExit,
  startTimeoutExit,
  stopTimeoutExit,
  useTimeoutExitTimeInfo,
} from '@/core/player/timeoutExit'
import Clock, { formatClock } from './Clock'
import SectionHead from './SectionHead'
import DurationGrid, { MAX_MINUTES, PRESETS } from './DurationGrid'
import ModeSeg from './ModeSeg'
import useTimeInfo from './useTimeInfo'

export { useTimeInfo }

export interface TimeoutExitEditModalType {
  show: () => void
}

interface TimeoutExitEditModalProps {
  timeInfo: ReturnType<typeof useTimeInfo>
}

const clampMinutes = (value: number) =>
  Math.min(MAX_MINUTES, Math.max(1, Math.trunc(Number.isFinite(value) ? value : 30)))

export default forwardRef<TimeoutExitEditModalType, TimeoutExitEditModalProps>(
  ({ timeInfo }, ref) => {
    const panelRef = useRef<AnimatedSlideUpPanelType>(null)
    const { ak, s } = useAk()
    const t = useI18n()
    const timer = useTimeoutExitTimeInfo()
    const { height: windowHeight } = useWindowSize()
    const savedMinutes = useSettingValue('player.timeoutExit')
    const afterTrackSetting = useSettingValue('player.timeoutExitPlayed')

    const [minutes, setMinutes] = useState(() => {
      const parsed = Math.trunc(Number(savedMinutes))
      return Number.isFinite(parsed) && parsed > 0 ? clampMinutes(parsed) : 30
    })
    const [custom, setCustom] = useState(() => !PRESETS.includes(minutes))

    const armed = timer.time >= 0 || timer.isPlayedStop || timeInfo.active
    const panelHeight = useMemo(
      () => Math.floor((windowHeight || Dimensions.get('window').height) * 0.8),
      [windowHeight]
    )

    const startTimer = useCallback(
      (value: number) => {
        const target = clampMinutes(value)
        cancelTimeoutExit()
        startTimeoutExit(target * 60)
        updateSetting({ 'player.timeoutExit': String(target) })
        toast(t('timeout_exit_tip_on', { time: formatClock(target * 60) }))
      },
      [t]
    )

    const stopTimer = useCallback(() => {
      if (timer.isPlayedStop) cancelTimeoutExit()
      else stopTimeoutExit()
      toast(t('timeout_exit_tip_cancel'))
    }, [t, timer.isPlayedStop])

    useImperativeHandle(ref, () => ({
      show() {
        panelRef.current?.setVisible(true)
      },
    }))

    const handlePick = useCallback(
      (value: number) => {
        setCustom(false)
        setMinutes(value)
        if (armed) startTimer(value)
      },
      [armed, startTimer]
    )

    const handleCustomMinutes = useCallback(
      (value: number) => {
        const next = clampMinutes(value)
        setCustom(true)
        setMinutes(next)
        if (armed) startTimer(next)
      },
      [armed, startTimer]
    )

    return (
      <AnimatedSlideUpPanel ref={panelRef} height={panelHeight} inline keepMounted>
        <View
          style={{
            flexGrow: 1,
            overflow: 'hidden',
            borderTopLeftRadius: s(14),
            borderTopRightRadius: s(14),
            backgroundColor: ak.tile,
          }}
        >
          <PanelSheetBackground />
          <PanelHandle onDragClose={() => panelRef.current?.setVisible(false)} />
          <PanelHeader
            title={t('timeout_exit_title')}
            subtitle="timer · timeout exit"
            meta={armed ? 'ON' : 'OFF'}
            right={
              <AkSwitch
                value={armed}
                onChange={(next) => (next ? startTimer(minutes) : stopTimer())}
              />
            }
            onClose={() => panelRef.current?.setVisible(false)}
          />

          <ScrollView
            keyboardShouldPersistTaps="always"
            style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}
            contentContainerStyle={{
              paddingLeft: s(16),
              paddingRight: s(16),
              paddingTop: s(2),
              paddingBottom: s(28),
            }}
          >
            <Clock
              time={timer.time}
              active={timer.time >= 0}
              isPlayedStop={timer.isPlayedStop}
              minutes={minutes}
            />

            <SectionHead index="01" title="时长" en="duration" count="06" />
            <DurationGrid
              minutes={minutes}
              custom={custom}
              onPick={handlePick}
              onCustomMinutes={handleCustomMinutes}
            />

            <SectionHead index="02" title="模式" en="mode" count="03" />
            <ModeSeg
              afterTrack={afterTrackSetting}
              onChange={(next) => {
                updateSetting({ 'player.timeoutExitPlayed': next })
              }}
              onRestart={() => startTimer(minutes)}
            />

            <Text size={10} style={{ marginTop: s(8), color: ak.fgSubtle, lineHeight: s(15) }}>
              {afterTrackSetting
                ? '播完本曲：到点后等当前歌曲结束再关闭'
                : '倒计时：到点立即退出播放器'}
            </Text>

            <View style={{ marginTop: s(14) }}>
              <AkButton
                onPress={() => startTimer(minutes)}
                variant="primary"
                size="lg"
                stretch
                labelEn={armed ? 'restart' : 'start'}
                accessibilityLabel={armed ? '重新计时' : '开始计时'}
              >
                {armed ? '重新计时' : '开始计时'}
              </AkButton>
            </View>
          </ScrollView>
        </View>
      </AnimatedSlideUpPanel>
    )
  }
)
