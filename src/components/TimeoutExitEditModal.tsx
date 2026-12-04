/**
 * 2026-12-03: reworked from the bottom-sheet SubPanel layout to the centered ConfirmAlert
 * dialog used by Q-music. The bottom sheet had a large blank area below the content, and
 * the keyboard-avoidance lift read as abrupt; the centered dialog stays compact and the
 * base Dialog already compensates for the keyboard smoothly (paddingBottom on the centered
 * container). Presets (10/20/30/60) and manual input are both kept.
 */
import { useRef, useImperativeHandle, forwardRef, useState, useEffect } from 'react'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import { View } from 'react-native'
import Button from '@/components/common/Button'
import Input, { type InputType } from '@/components/common/Input'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import {
  cancelTimeoutExit,
  getTimeoutExitTime,
  onTimeUpdate,
  startTimeoutExit,
  stopTimeoutExit,
  useTimeoutExitTimeInfo,
} from '@/core/player/timeoutExit'
import { useI18n } from '@/lang'
import CheckBox from './common/CheckBox'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'

const MAX_MIN = 1440
const PRESET_MINUTES = [10, 20, 30, 60]
const rxp = /([1-9]\d*)/
const formatTime = (time: number) => {
  // d = d ? d.toString() + ':' : ''
  // time = time % 86400
  let h = Math.trunc(time / 3600)
  let hStr = h ? h.toString() + ':' : ''
  time = time % 3600
  const m = Math.trunc(time / 60)
    .toString()
    .padStart(2, '0')
  const s = Math.trunc(time % 60)
    .toString()
    .padStart(2, '0')
  return `${hStr}${m}:${s}`
}
const Status = () => {
  const theme = useTheme()
  const t = useI18n()
  const exitTimeInfo = useTimeoutExitTimeInfo()
  return (
    <View style={styles.tip}>
      {exitTimeInfo.time < 0 ? (
        <Text>{t('timeout_exit_tip_off')}</Text>
      ) : (
        <Text>{t('timeout_exit_tip_on', { time: formatTime(exitTimeInfo.time) })}</Text>
      )}
      {exitTimeInfo.isPlayedStop ? (
        <Text color={theme['c-font-label']} size={13}>
          {t('timeout_exit_btn_wait_tip')}
        </Text>
      ) : null}
    </View>
  )
}

const Setting = () => {
  const t = useI18n()
  const timeoutExitPlayed = useSettingValue('player.timeoutExitPlayed')
  const onCheckChange = (check: boolean) => {
    updateSetting({ 'player.timeoutExitPlayed': check })
  }

  return (
    <View style={styles.checkbox}>
      <CheckBox
        check={timeoutExitPlayed}
        label={t('timeout_exit_label_isPlayed')}
        onChange={onCheckChange}
      />
    </View>
  )
}

export const useTimeInfo = () => {
  const [exitTimeInfo, setExitTimeInfo] = useState({
    cancelText: '',
    confirmText: '',
    isPlayedStop: false,
    active: false,
  })
  const t = useI18n()

  useEffect(() => {
    let active: boolean | null = null
    const remove = onTimeUpdate((time, isPlayedStop) => {
      if (time < 0) {
        if (active !== false) {
          setExitTimeInfo({
            cancelText: isPlayedStop ? t('timeout_exit_btn_wait_cancel') : '',
            confirmText: t('btn_confirm'),
            isPlayedStop,
            active: false,
          })
          active = false
        }
      } else {
        if (active !== true) {
          setExitTimeInfo({
            cancelText: t('timeout_exit_btn_cancel'),
            confirmText: t('timeout_exit_btn_update'),
            isPlayedStop,
            active: true,
          })
          active = true
        }
      }
    })

    return () => {
      remove()
    }
  }, [t])

  return exitTimeInfo
}

export interface TimeoutExitEditModalType {
  show: () => void
}
interface TimeoutExitEditModalProps {
  timeInfo: ReturnType<typeof useTimeInfo>
}

export default forwardRef<TimeoutExitEditModalType, TimeoutExitEditModalProps>(
  ({ timeInfo }, ref) => {
    const alertRef = useRef<ConfirmAlertType>(null)
    const timeInputRef = useRef<InputType>(null)
    const [timeText, setTimeText] = useState('')
    const [visible, setVisible] = useState(false)
    const t = useI18n()
    const theme = useTheme()

    useEffect(() => {
      alertRef.current?.setVisible(visible)
    }, [visible])

    useImperativeHandle(ref, () => ({
      show() {
        setTimeText(settingState.setting['player.timeoutExit'] || '')
        setVisible(true)
      },
    }))

    const handleCancel = () => {
      if (timeInfo.isPlayedStop) {
        cancelTimeoutExit()
        return
      }
      if (!timeInfo.active) return
      stopTimeoutExit()
      toast(t('timeout_exit_tip_cancel'))
    }
    const applyTime = (timeStr: string) => {
      if (rxp.test(timeStr)) {
        timeStr = RegExp.$1
        if (parseInt(timeStr) > MAX_MIN) {
          toast(t('timeout_exit_tip_max', { num: MAX_MIN }))
          return
        }
      } else {
        if (timeStr.length) toast(t('input_error'))
        timeStr = ''
      }
      if (!timeStr) return
      const time = parseInt(timeStr)
      cancelTimeoutExit()
      startTimeoutExit(time * 60)
      toast(t('timeout_exit_tip_on', { time: formatTime(getTimeoutExitTime()) }))
      updateSetting({ 'player.timeoutExit': String(time) })
      alertRef.current?.setVisible(false)
    }

    const handleConfirm = () => {
      applyTime(timeText.trim())
    }

    // Presets fill the input without touching the keyboard; the selected preset is
    // highlighted, matching Q-music's behavior. Manual input remains fully available.
    const handlePreset = (minutes: number) => {
      setTimeText(String(minutes))
    }

    return visible ? (
      <ConfirmAlert
        ref={alertRef}
        onHide={() => {
          setVisible(false)
        }}
        cancelText={timeInfo.cancelText}
        confirmText={timeInfo.confirmText}
        onCancel={handleCancel}
        onConfirm={handleConfirm}
      >
        <View style={styles.alertContent}>
          <Status />
          <View style={styles.inputContent}>
            <Input
              ref={timeInputRef}
              placeholder={t('timeout_exit_input_tip')}
              keyboardType="number-pad"
              returnKeyType="done"
              value={timeText}
              onChangeText={setTimeText}
              onSubmitEditing={handleConfirm}
              style={{ ...styles.input, backgroundColor: theme['c-primary-input-background'] }}
            />
            <Text style={styles.inputLabel}>{t('timeout_exit_min')}</Text>
          </View>
          <View style={styles.presetRow}>
            {PRESET_MINUTES.map((minutes) => (
              <Button
                key={minutes}
                accessibilityRole="button"
                accessibilityLabel={`${minutes}${t('timeout_exit_min')}`}
                accessibilityState={{ selected: timeText == String(minutes) }}
                onPress={() => handlePreset(minutes)}
                style={{
                  ...styles.presetBtn,
                  backgroundColor:
                    timeText == String(minutes)
                      ? theme['c-primary']
                      : theme['c-primary-input-background'],
                }}
              >
                <Text
                  size={12}
                  color={timeText == String(minutes) ? theme['c-on-primary'] : theme['c-font']}
                >
                  {minutes} {t('timeout_exit_min')}
                </Text>
              </Button>
            ))}
          </View>
          <Setting />
        </View>
      </ConfirmAlert>
    ) : null
  }
)

const styles = createStyle({
  alertContent: {
    flexShrink: 1,
    flexDirection: 'column',
  },
  tip: {
    marginBottom: 8,
  },
  checkbox: {
    marginTop: 5,
  },
  inputContent: {
    marginTop: 8,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: {
    flexGrow: 1,
    flexShrink: 1,
  },
  inputLabel: {
    marginLeft: 8,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 6,
    marginVertical: 12,
  },
  presetBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
