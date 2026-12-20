import { memo, useRef, useState, useEffect } from 'react'
import { View, Clipboard, Text as RNText } from 'react-native'
import { getLogs, clearLogs } from '@/utils/log'

import { toast } from '@/utils/tools'
import LogConfirmAlert, { type LogConfirmAlertType } from '@/components/common/LogConfirmAlert'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import AkSwitch from '../../prts/AkSwitch'
import AkButton from '../../prts/AkButton'
import { useAk } from '../../prts/useAk'
import AkField from '../Sync/AkField'

const DEFAULT_MAX_LOG_LINES = 200

export default memo(() => {
  const t = useI18n()
  const { ak, s } = useAk()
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

  const commitMaxLines = (text: string) => {
    const num = parseInt(text, 10)
    setMaxLogLines(!isNaN(num) && num > 0 ? num : DEFAULT_MAX_LOG_LINES)
  }

  const handleCleanLog = async () => {
    await clearLogs()
    toast(t('setting_other_log_tip_clean_success'))
    getErrorLog()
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
  const handleSetEnableAudioFxLog = (enable: boolean) =>
    updateSetting({ 'player.isEnableAudioFxLog': enable })

  useEffect(() => {
    isUnmountedRef.current = false
    return () => {
      isUnmountedRef.current = true
    }
  }, [])

  const logItems = [
    {
      key: 'account',
      label: t('setting_other_log_account_log'),
      value: isEnableAccountLog,
      disabled: !isEnableLog,
      onChange: handleSetEnableAccountLog,
    },
    {
      key: 'player',
      label: t('setting_other_log_player_log'),
      value: isEnablePlayerLog,
      disabled: !isEnableLog,
      onChange: handleSetEnablePlayerLog,
    },
    {
      key: 'search',
      label: t('setting_other_log_search_log'),
      value: isEnableSearchLog,
      disabled: !isEnableLog,
      onChange: handleSetEnableSearchLog,
    },
    {
      key: 'sync',
      label: t('setting_other_log_sync_log'),
      value: isEnableSyncLog,
      disabled: !isEnableLog,
      onChange: handleSetEnableSyncLog,
    },
    {
      key: 'xiaoai',
      label: t('setting_other_log_xiaoai_log'),
      value: isEnableXiaoaiLog,
      disabled: !isEnableLog,
      onChange: handleSetEnableXiaoaiLog,
    },
    {
      key: 'plugin',
      label: t('setting_other_log_plugin_log'),
      value: isEnablePluginLog,
      disabled: !isEnableLog,
      onChange: handleSetEnablePluginLog,
    },
  ].concat(
    isEnableSoundSetting
      ? [
          {
            key: 'audioFx',
            label: t('setting_play_audiofx_log'),
            value: isEnableAudioFxLog,
            disabled: !isEnableLog,
            onChange: handleSetEnableAudioFxLog,
          },
        ]
      : []
  )

  const renderSwitchRow = (
    key: string,
    label: string,
    value: boolean,
    disabled: boolean,
    onChange: (check: boolean) => void
  ) => (
    <View
      key={key}
      style={{
        minHeight: s(34),
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: s(16),
        paddingRight: s(12),
      }}
    >
      <Text size={15} color={ak.fg} numberOfLines={1} style={{ flex: 1, paddingRight: s(8) }}>
        {label}
      </Text>
      <AkSwitch value={value} onChange={onChange} disabled={disabled} />
    </View>
  )

  return (
    <>
      {renderSwitchRow(
          'enableLog',
          t('setting_other_log_enable_all'),
          isEnableLog,
          false,
          handleSetEnableLog
        )}
        {logItems.map((item) =>
          renderSwitchRow(item.key, item.label, item.value, Boolean(item.disabled), item.onChange)
        )}
        <View
          style={{
            minHeight: s(30),
            flexDirection: 'row',
            alignItems: 'center',
            paddingLeft: s(16),
            paddingRight: s(12),
          }}
        >
          <Text size={14} color={ak.fg} numberOfLines={1} style={{ flex: 1 }}>
            {t('setting_other_log_clean_all')}
          </Text>
          <AkButton
            size="sm"
            variant="danger"
            onPress={() => {
              void handleCleanLog()
            }}
          >
            {t('setting_other_log_btn_clean')}
          </AkButton>
        </View>
        <View style={{ paddingLeft: s(16), paddingRight: s(12), paddingTop: s(4), paddingBottom: s(2) }}>
          <Text size={14} color={ak.fg} numberOfLines={1}>
            {t('setting_other_log_max_lines')}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: s(6) }}>
            <AkField
              inline
              width={160}
              value={String(maxLogLines)}
              onCommit={commitMaxLines}
              keyboardType="number-pad"
            />
            <View style={{ width: s(8) }} />
            <AkButton size="sm" onPress={openLogModal}>
              {t('setting_other_log_btn_show')}
            </AkButton>
          </View>
        </View>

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
        <View style={{ flexGrow: 1, flexShrink: 1, flexDirection: 'column' }}>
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
