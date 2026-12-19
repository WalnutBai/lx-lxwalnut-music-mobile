import { memo, useRef, useState, useEffect } from 'react'
import { View, Clipboard, Text as RNText } from 'react-native'
import { getLogs, clearLogs, exportLogs } from '@/utils/log'

import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'
import InputItem from '../../components/InputItem'
import { createStyle, toast } from '@/utils/tools'
import LogConfirmAlert, { type LogConfirmAlertType } from '@/components/common/LogConfirmAlert'
import CheckBoxItem from '../../components/CheckBoxItem'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'

const DEFAULT_MAX_LOG_LINES = 200

export default memo(() => {
  const t = useI18n()
  const alertRef = useRef<LogConfirmAlertType>(null)
  const [logLines, setLogLines] = useState<string[]>([])
  const [isTruncated, setIsTruncated] = useState(false)
  const isUnmountedRef = useRef(true)

  const isEnableLog = useSettingValue('common.isEnableLog')
  const isEnableAccountLog = useSettingValue('common.isEnableAccountLog')
  const isEnablePlayerLog = useSettingValue('common.isEnablePlayerLog')
  const isEnableSearchLog = useSettingValue('common.isEnableSearchLog')
  const isEnableSyncLog = useSettingValue('common.isEnableSyncLog')
  const isEnableXiaoaiLog = useSettingValue('common.isEnableXiaoaiLog')
  const isEnablePluginLog = useSettingValue('common.isEnablePluginLog')
  const isEnableCarLog = useSettingValue('common.isEnableCarLog')
  const isEnableAudioFxLog = useSettingValue('player.isEnableAudioFxLog')
  const isEnableSoundSetting = useSettingValue('player.isEnableSoundSetting')
  const [maxLogLines, setMaxLogLines] = useState(DEFAULT_MAX_LOG_LINES)

  const copyToClipboard = async (text: string) => {
    try {
      await Clipboard.setString(text)
      toast(t('setting_other_log_tip_copy_success'))
    } catch {
      toast(t('setting_other_log_tip_copy_failed'))
    }
  }

  const handleCopyAll = () => {
    const text = logLines.join('\n\n')
    copyToClipboard(text)
  }

  const handleExport = () => {
    void exportLogs()
      .then((path) => {
        toast(`${t('setting_other_log_tip_export_success')}\n${path}`)
      })
      .catch(() => {
        toast(t('setting_other_log_tip_export_failed'))
      })
  }

  const getErrorLog = () => {
    void getLogs().then((log) => {
      if (isUnmountedRef.current) return
      const logArr = log.split(/^----lx log----\n|\n----lx log----\n|\n----lx log----$/)
      logArr.reverse()
      const filtered = logArr.filter((line) => line.trim())
      if (filtered.length > maxLogLines) {
        setIsTruncated(true)
        setLogLines(filtered.slice(0, maxLogLines))
      } else {
        setIsTruncated(false)
        setLogLines(filtered)
      }
    })
  }

  const renderLogItem = (item: string, index: number) => (
    <RNText
      key={index}
      selectable={true}
      style={{ fontSize: 13, lineHeight: 18, paddingVertical: 4 }}
    >
      {item}
    </RNText>
  )

  const openLogModal = () => {
    getErrorLog()
    alertRef.current?.setVisible(true)
  }

  const handleMaxLogLinesChange = (text: string, callback: (value: string) => void) => {
    if (text === '' || text === undefined) {
      setMaxLogLines(DEFAULT_MAX_LOG_LINES)
      callback(String(DEFAULT_MAX_LOG_LINES))
      return
    }
    const num = parseInt(text, 10)
    if (!isNaN(num) && num > 0) {
      setMaxLogLines(num)
      callback(String(num))
    } else {
      setMaxLogLines(DEFAULT_MAX_LOG_LINES)
      callback(String(DEFAULT_MAX_LOG_LINES))
    }
  }

  const handleCleanLog = () => {
    void clearLogs().then(() => {
      toast(t('setting_other_log_tip_clean_success'))
      getErrorLog()
    })
  }

  const handleSetEnableLog = (enable: boolean) => {
    global.lx.isEnableLog = enable
    updateSetting({ 'common.isEnableLog': enable })
  }

  const handleSetEnableAccountLog = (enable: boolean) =>
    updateSetting({ 'common.isEnableAccountLog': enable })
  const handleSetEnablePlayerLog = (enable: boolean) =>
    updateSetting({ 'common.isEnablePlayerLog': enable })
  const handleSetEnableSearchLog = (enable: boolean) =>
    updateSetting({ 'common.isEnableSearchLog': enable })
  const handleSetEnableSyncLog = (enable: boolean) => {
    global.lx.isEnableSyncLog = enable
    updateSetting({ 'common.isEnableSyncLog': enable })
  }
  const handleSetEnableXiaoaiLog = (enable: boolean) =>
    updateSetting({ 'common.isEnableXiaoaiLog': enable })
  const handleSetEnablePluginLog = (enable: boolean) =>
    updateSetting({ 'common.isEnablePluginLog': enable })
  const handleSetEnableCarLog = (enable: boolean) =>
    updateSetting({ 'common.isEnableCarLog': enable })
  const handleSetEnableAudioFxLog = (enable: boolean) =>
    updateSetting({ 'player.isEnableAudioFxLog': enable })

  useEffect(() => {
    isUnmountedRef.current = false
    return () => {
      isUnmountedRef.current = true
    }
  }, [])

  return (
    <>
      <SubTitle title={t('setting_other_log')}>
        <View style={styles.checkBox}>
          <CheckBoxItem
            check={isEnableLog}
            label={t('setting_other_log_enable_all')}
            onChange={handleSetEnableLog}
          />
          <CheckBoxItem
            check={isEnableAccountLog}
            label={t('setting_other_log_account_log')}
            onChange={handleSetEnableAccountLog}
            disabled={!isEnableLog}
          />
          <CheckBoxItem
            check={isEnablePlayerLog}
            label={t('setting_other_log_player_log')}
            onChange={handleSetEnablePlayerLog}
            disabled={!isEnableLog}
          />
          <CheckBoxItem
            check={isEnableSearchLog}
            label={t('setting_other_log_search_log')}
            onChange={handleSetEnableSearchLog}
            disabled={!isEnableLog}
          />
          <CheckBoxItem
            check={isEnableSyncLog}
            label={t('setting_other_log_sync_log')}
            onChange={handleSetEnableSyncLog}
            disabled={!isEnableLog}
          />
          <CheckBoxItem
            check={isEnableXiaoaiLog}
            label={t('setting_other_log_xiaoai_log')}
            onChange={handleSetEnableXiaoaiLog}
            disabled={!isEnableLog}
          />
          <CheckBoxItem
            check={isEnablePluginLog}
            label={t('setting_other_log_plugin_log')}
            onChange={handleSetEnablePluginLog}
            disabled={!isEnableLog}
          />
          <CheckBoxItem
            check={isEnableCarLog}
            label={t('setting_other_log_car_log')}
            onChange={handleSetEnableCarLog}
            disabled={!isEnableLog}
          />
          {isEnableSoundSetting ? (
            <CheckBoxItem
              check={isEnableAudioFxLog}
              label={t('setting_play_audiofx_log')}
              onChange={handleSetEnableAudioFxLog}
              disabled={!isEnableLog}
            />
          ) : null}
        </View>
        <View style={styles.logLimitRow}>
          <View style={styles.logLimitInput}>
            <InputItem
              label={t('setting_other_log_max_lines')}
              value={String(maxLogLines)}
              onChanged={handleMaxLogLinesChange}
              keyboardType="number-pad"
              style={styles.compactInput}
            />
          </View>
          <View style={styles.logButton}>
            <Button onPress={openLogModal}>{t('setting_other_log_btn_show')}</Button>
          </View>
          <View style={styles.logButton}>
            <Button onPress={handleExport}>{t('setting_other_log_btn_export')}</Button>
          </View>
        </View>
      </SubTitle>
      <LogConfirmAlert
        ref={alertRef}
        cancelText={t('setting_other_log_btn_hide')}
        confirmText={t('setting_other_log_btn_clean')}
        onConfirm={handleCleanLog}
        showConfirm={logLines.length > 0}
        reverseBtn={true}
        middleText={t('setting_other_log_btn_copy_all')}
        onMiddle={handleCopyAll}
        showMiddle={logLines.length > 0}
      >
        <View style={styles.renameContent}>
          {logLines.length > 0 ? (
            <>
              {isTruncated ? (
                <Text style={{ color: 'orange', paddingVertical: 4 }} size={13}>
                  {t('setting_other_log_tip_truncated', { num: maxLogLines })}
                </Text>
              ) : null}
              {logLines.map((item, index) => renderLogItem(item, index))}
            </>
          ) : (
            <Text size={13}>{t('setting_other_log_tip_null')}</Text>
          )}
        </View>
      </LogConfirmAlert>
    </>
  )
})

const styles = createStyle({
  checkBox: {
    paddingBottom: 15,
    marginLeft: -25,
  },
  logLimitRow: {
    marginLeft: -25,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  logLimitInput: {
    flex: 1,
  },
  compactInput: {
    maxWidth: 150,
  },
  logButton: {
    marginBottom: 15,
  },
  renameContent: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'column',
  },
})
