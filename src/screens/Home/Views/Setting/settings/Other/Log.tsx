import { memo, useRef, useState, useEffect } from 'react'
import { View, Clipboard, Text as RNText, ScrollView, Dimensions } from 'react-native'
import { getLogs, clearLogs } from '@/utils/log'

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

const DEFAULT_MAX_LOG_LINES = 2000
const LIST_MAX_HEIGHT = Dimensions.get('window').height * 0.5

export default memo(() => {
  const t = useI18n()
  const alertRef = useRef<LogConfirmAlertType>(null)
  const [logLines, setLogLines] = useState<string[]>([])
  const [isTruncated, setIsTruncated] = useState(false)
  const isUnmountedRef = useRef(true)

  // 改用响应式读取，确保恢复/外部修改设置后界面能实时刷新
  // （原 useState(settingState.setting[...]) 仅在挂载时快照一次，会导致显示值与实际值不一致）
  const isEnableLog = useSettingValue('common.isEnableLog')
  const isEnableSyncErrorLog = useSettingValue('common.isEnableSyncLog')
  const isEnableUserApiLog = useSettingValue('common.isEnableUserApiLog')
  const isEnableWebDAVLog = useSettingValue('common.isEnableWebDAVLog')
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

  const handleSetEnableSyncErrorLog = (enable: boolean) => {
    global.lx.isEnableSyncLog = enable
    updateSetting({ 'common.isEnableSyncLog': enable })
  }

  const handleSetEnableUserApiLog = (enable: boolean) => {
    global.lx.isEnableUserApiLog = enable
    updateSetting({ 'common.isEnableUserApiLog': enable })
  }

  const handleSetEnableWebDAVLog = (enable: boolean) => {
    updateSetting({ 'common.isEnableWebDAVLog': enable })
  }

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
            check={isEnableSyncErrorLog}
            label={t('setting_other_log_sync_log')}
            onChange={handleSetEnableSyncErrorLog}
            disabled={!isEnableLog}
          />
          <CheckBoxItem
            check={isEnableUserApiLog}
            label={t('setting_other_log_user_api_log')}
            onChange={handleSetEnableUserApiLog}
            disabled={!isEnableLog}
          />
          <CheckBoxItem
            check={isEnableWebDAVLog}
            label={t('setting_other_log_webdav_log')}
            onChange={handleSetEnableWebDAVLog}
            disabled={!isEnableLog}
          />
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
