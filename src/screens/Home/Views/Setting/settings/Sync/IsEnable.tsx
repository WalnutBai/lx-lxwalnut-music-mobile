import { memo, useCallback, useState, useEffect, useRef, useMemo } from 'react'
import { View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Input from '@/components/common/Input'
import { connectServer, disconnectServer } from '@/plugins/sync'
import { getWIFIIPV4Address } from '@/utils/nativeModules/utils'
import { toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { addSyncHostHistory, getSyncHost, setSyncHost } from '@/utils/data'
import { setSyncMessage } from '@/core/sync'
import { useSettingValue } from '@/store/setting/hook'
import settingState from '@/store/setting/state'
import { useStatus } from '@/store/sync/hook'
import Text from '@/components/common/Text'
import { SYNC_CODE } from '@/plugins/sync/constants'
import AkRow from '../../prts/AkRow'
import AkSwitch from '../../prts/AkSwitch'
import { useAk } from '../../prts/useAk'
import AkField from './AkField'
import History from './History'

const addressRxp = /^https?:\/\/\S+$/i

export default memo(() => {
  const [host, setHost] = useState('')
  const hostRef = useRef({ saved: '', draft: '' })
  const [canEnable, setCanEnable] = useState(false)
  const t = useI18n()
  const { ak, s } = useAk()
  const setIsEnableSync = useCallback((enable: boolean) => {
    updateSetting({ 'sync.enable': enable })
  }, [])
  const syncStatus = useStatus()
  const isEnableSync = useSettingValue('sync.enable')
  const isUnmountedRef = useRef(true)
  const [address, setAddress] = useState('')
  const [authCode, setAuthCode] = useState('')
  const confirmAlertRef = useRef<ConfirmAlertType>(null)

  useEffect(() => {
    isUnmountedRef.current = false
    void getSyncHost().then((host) => {
      if (isUnmountedRef.current) return
      hostRef.current = { saved: host, draft: host }
      setHost(host)
      setCanEnable(addressRxp.test(host.trim()))
    })
    void getWIFIIPV4Address().then((address) => {
      if (isUnmountedRef.current) return
      setAddress(address)
    })

    return () => {
      isUnmountedRef.current = true
    }
  }, [])

  useEffect(() => {
    switch (syncStatus.message) {
      case SYNC_CODE.authFailed:
        toast(t('setting_sync_code_fail'))
      case SYNC_CODE.missingAuthCode:
        confirmAlertRef.current?.setVisible(true)
        break
      case SYNC_CODE.msgBlockedIp:
        toast(t('setting_sync_code_blocked_ip'))
        break
      default:
        break
    }
  }, [syncStatus.message, t])

  const handleDraftHost = useCallback((value: string) => {
    if (settingState.setting['sync.enable']) return
    hostRef.current.draft = value
    setCanEnable(addressRxp.test(value.trim()))
  }, [])

  const handleUpdateHost = useCallback((value: string) => {
    if (settingState.setting['sync.enable']) return
    const next = addressRxp.test(value.trim()) ? value.trim() : ''
    if (!next && value) toast(t('setting_sync_host_value_error_tip'), 'long')
    handleDraftHost(next)
    if (next !== hostRef.current.saved) {
      hostRef.current.saved = next
      void setSyncHost(next)
      setHost(next)
    }
    return next
  }, [handleDraftHost, t])

  const handleSetEnableSync = useCallback((enable: boolean) => {
    if (!enable) {
      setIsEnableSync(false)
      void disconnectServer()
      return
    }
    // Commit the latest input before connecting, including a pending blur.
    const target = handleUpdateHost(hostRef.current.draft)
    if (!target) return
    setIsEnableSync(true)
    void addSyncHostHistory(target)
    void connectServer(target)
  }, [handleUpdateHost, setIsEnableSync])

  const status = useMemo(() => {
    let status
    switch (syncStatus.message) {
      case SYNC_CODE.msgBlockedIp:
        status = t('setting_sync_code_blocked_ip')
        break
      case SYNC_CODE.authFailed:
        status = t('setting_sync_code_fail')
        break
      default:
        status = syncStatus.message
          ? syncStatus.message
          : syncStatus.status
            ? t('setting_sync_status_enabled')
            : t('sync_status_disabled')
        break
    }
    return status
  }, [syncStatus.message, syncStatus.status, t])

  const handleCancelSetCode = useCallback(() => {
    setSyncMessage('')
    confirmAlertRef.current?.setVisible(false)
  }, [])
  const handleSetCode = useCallback(() => {
    if (settingState.setting['sync.enable'] && hostRef.current.saved) void connectServer(hostRef.current.saved, authCode)
    setAuthCode('')
    confirmAlertRef.current?.setVisible(false)
  }, [authCode])

  return (
    <>
      <View style={{ paddingHorizontal: s(12), paddingTop: s(4) }}>
        <Text size={12} color={ak.fgMuted}>{t('setting_sync_service_help')}</Text>
        <AkField
          value={host}
          onChangeText={handleDraftHost}
          onCommit={handleUpdateHost}
          label={t('setting_sync_host_label')}
          placeholder={t('setting_sync_host_value_tip')}
          icon="server"
          keyboardType="url"
          disabled={isEnableSync}
        />
      </View>
      <History setHost={handleUpdateHost} />
      <AkRow
        label={t('setting_sync_enable')}
        desc={!canEnable && !isEnableSync ? t('setting_sync_service_address_required') : undefined}
        disabled={!canEnable && !isEnableSync}
        active={isEnableSync}
        right={
          <AkSwitch value={isEnableSync} onChange={handleSetEnableSync} disabled={!canEnable && !isEnableSync} />
        }
      />
      <View style={{ paddingHorizontal: s(12), paddingTop: s(6), paddingBottom: s(4) }}>
        <Text
          size={12}
          color={ak.fgMuted}
          numberOfLines={1}
          style={{ lineHeight: s(12) * 1.5 }}
        >
          {t('setting_sync_address', { address })}
        </Text>
        <Text
          size={12}
          color={ak.fgMuted}
          numberOfLines={1}
          style={{ lineHeight: s(12) * 1.5 }}
        >
          {t('setting_sync_status', { status })}
        </Text>
      </View>
      <ConfirmAlert onCancel={handleCancelSetCode} onConfirm={handleSetCode} ref={confirmAlertRef}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexDirection: 'column' }}>
          <Text style={{ marginBottom: s(5) }}>{t('setting_sync_code_label')}</Text>
          <Input
            placeholder={t('setting_sync_code_input_tip')}
            value={authCode}
            onChangeText={setAuthCode}
            underlineColorAndroid="transparent"
            size={14}
            style={{
              flexGrow: 1,
              flexShrink: 1,
              minWidth: s(260),
              height: s(36),
              borderWidth: s(1),
              borderColor: ak.borderStrong,
              backgroundColor: ak.surface,
              borderRadius: 2,
            }}
          />
        </View>
      </ConfirmAlert>
    </>
  )
})
