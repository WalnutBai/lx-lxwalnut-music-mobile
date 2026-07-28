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
import { getListRenderLog, clearListRenderLog, type ListRenderDiagnostic } from '@/utils/listRenderLog'

const DEFAULT_MAX_LOG_LINES = 2000
const LIST_MAX_HEIGHT = Dimensions.get('window').height * 0.5

export default memo(() => {
  const t = useI18n()
  const alertRef = useRef<LogConfirmAlertType>(null)
  const [logLines, setLogLines] = useState<string[]>([])
  const [listRenderLogs, setListRenderLogs] = useState<ListRenderDiagnostic[]>([])
  const [isTruncated, setIsTruncated] = useState(false)
  const isUnmountedRef = useRef(true)
  
  // 改用响应式读取，确保恢复/外部修改设置后界面能实时刷新
  // （原 useState(settingState.setting[...]) 仅在挂载时快照一次，会导致显示值与实际值不一致）
  const isEnableLog = useSettingValue('common.isEnableLog')
  const isEnableSyncErrorLog = useSettingValue('common.isEnableSyncLog')
  const isEnableUserApiLog = useSettingValue('common.isEnableUserApiLog')
  const isEnableWebDAVLog = useSettingValue('common.isEnableWebDAVLog')
  const isEnableListRenderLog = useSettingValue('common.isEnableListRenderLog')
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
    let text = logLines.join('\n\n')
    if (listRenderLogs.length > 0) {
      const renderText = listRenderLogs
        .map((d) => `[${d.abnormal ? '异常' : '正常'}] ${d.time} listId=${d.listId} ${t('setting_other_log_list_render_should')}=${d.shouldRender} ${t('setting_other_log_list_render_actual')}=${d.actuallyRendered}\n${d.reason}`)
        .join('\n\n')
      text += `\n\n========== ${t('setting_other_log_list_render_title')} ==========\n\n` + renderText
    }
    copyToClipboard(text)
  }

  const getErrorLog = () => {
    void getLogs().then((log) => {
      if (isUnmountedRef.current) return
      const logArr = log.split(/^----lx log----\n|\n----lx log----\n|\n----lx log----$/)
      logArr.reverse()
      const filtered = logArr.filter(line => line.trim())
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
    <RNText key={index} selectable={true} style={{ fontSize: 13, lineHeight: 18, paddingVertical: 4 }}>
      {item}
    </RNText>
  )

  const openLogModal = () => {
    getErrorLog()
    setListRenderLogs(isEnableListRenderLog ? getListRenderLog() : [])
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
    if (listRenderLogs.length > 0) {
      clearListRenderLog()
      setListRenderLogs([])
    }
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

  const handleSetEnableListRenderLog = (enable: boolean) => {
    updateSetting({ 'common.isEnableListRenderLog': enable })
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
          <CheckBoxItem
            check={isEnableListRenderLog}
            label={t('setting_other_log_list_render')}
            onChange={handleSetEnableListRenderLog}
          />
        </View>
        <View style={{ marginLeft: -25 }}>
          <InputItem
            label={t('setting_other_log_max_lines')}
            value={String(maxLogLines)}
            onChanged={handleMaxLogLinesChange}
            keyboardType="number-pad"
          />
        </View>
        <View style={styles.btn}>
          <Button onPress={openLogModal}>{t('setting_other_log_btn_show')}</Button>
        </View>
      </SubTitle>
      <LogConfirmAlert
        ref={alertRef}
        cancelText={t('setting_other_log_btn_hide')}
        confirmText={t('setting_other_log_btn_clean')}
        onConfirm={handleCleanLog}
        showConfirm={logLines.length > 0 || listRenderLogs.length > 0}
        reverseBtn={true}
        middleText={t('setting_other_log_btn_copy_all')}
        onMiddle={handleCopyAll}
        showMiddle={logLines.length > 0 || listRenderLogs.length > 0}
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
          {isEnableListRenderLog && listRenderLogs.length > 0 ? (
            <>
              <Text style={styles.renderHeading}>{t('setting_other_log_list_render_title')}</Text>
              {listRenderLogs.map((d) => (
                <View key={d.id} style={styles.renderCard}>
                  <Text style={[styles.renderStatus, { color: d.abnormal ? 'red' : 'green' }]}>
                    {d.abnormal ? t('setting_other_log_list_render_abnormal') : t('setting_other_log_list_render_normal')} · {d.time}
                  </Text>
                  <RNText selectable style={styles.renderLine}>{`listId: ${d.listId}`}</RNText>
                  <RNText selectable style={styles.renderLine}>{`${t('setting_other_log_list_render_should')}: ${d.shouldRender}    ${t('setting_other_log_list_render_actual')}: ${d.actuallyRendered}`}</RNText>
                  <RNText selectable style={styles.renderReason}>{d.reason}</RNText>
                </View>
              ))}
            </>
          ) : null}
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
  btn: {
    flexDirection: 'row',
  },
  renameContent: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'column',
  },
  renderHeading: {
    fontSize: 15,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  renderCard: {
    borderBottomWidth: 1,
    borderColor: '#dddddd',
    paddingVertical: 8,
  },
  renderStatus: {
    fontSize: 13,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  renderLine: {
    fontSize: 13,
    lineHeight: 18,
  },
  renderReason: {
    fontSize: 12,
    lineHeight: 16,
    color: '#666666',
    marginTop: 4,
  },
})
