import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'
import { getSyncHost } from '@/utils/data'
import { testConnection, resetClient } from '@/utils/webdav'
import {
  getWebDAVSyncStatus,
  loadWebDAVSyncStatus,
  manualDownloadBackup,
  manualSyncBackup,
  manualUploadBackup,
  resolveWebDAVSync,
  subscribeWebDAVSyncStatus,
} from '@/core/sync/webdavSync'
import Text from '@/components/common/Text'
import type { ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import AkButton from '../../prts/AkButton'
import { useAk } from '../../prts/useAk'
import AkField from './AkField'
import FrequencySlider from './FrequencySlider'
import IsEnable from './IsEnable'
import History from './History'
import CheckGrid, { type CheckGridItem } from '../Backup/CheckGrid'
import ProgressRow from './ProgressRow'
import WebDAVConflictDialog from './WebDAVConflictDialog'

type ScreenTask = 'sync' | 'upload' | 'download' | 'test'

export default memo(() => {
  const t = useI18n()
  const { ak, s } = useAk()
  const isAutoSync = useSettingValue('sync.webdav.autoSync')
  const autoSyncFrequency = useSettingValue('sync.webdav.autoSyncFrequency')
  const isSyncLists = useSettingValue('sync.webdav.syncLists')
  const isSyncPlayStats = useSettingValue('sync.webdav.syncPlayStats')
  const isSyncSettings = useSettingValue('sync.webdav.syncSettings')
  const isSyncUserApis = useSettingValue('sync.webdav.syncUserApis')
  const isSyncThemes = useSettingValue('sync.webdav.syncThemes')
  const isSyncImages = useSettingValue('sync.webdav.syncImages')
  const isSyncCookies = useSettingValue('sync.webdav.syncCookies')
  const webdavUrl = useSettingValue('sync.webdav.url')
  const webdavUsername = useSettingValue('sync.webdav.username')
  const webdavPassword = useSettingValue('sync.webdav.password')
  const webdavPath = useSettingValue('sync.webdav.path')

  const [screenTask, setScreenTask] = useState<ScreenTask | null>(null)
  const activeTask = useRef<ScreenTask | null>(null)
  const [sync, setSync] = useState(getWebDAVSyncStatus)
  const conflictDialog = useRef<ConfirmAlertType>(null)
  const [host, setHost] = useState('')

  useEffect(() => {
    void getSyncHost().then(setHost)
    const refresh = () => setSync(getWebDAVSyncStatus())
    const unsubscribe = subscribeWebDAVSyncStatus(refresh)
    refresh()
    void loadWebDAVSyncStatus().then(refresh, refresh)
    return unsubscribe
  }, [])

  const effectiveFrequency = isAutoSync ? autoSyncFrequency : 'off'
  const active = screenTask ?? sync.busy
  const disabled = active !== null
  const pendingGroups = new Set(sync.pending.map(({ group, id }) => group ?? id)).size

  const setSyncOption = (key: keyof LX.AppSetting) => (enable: boolean) => {
    if (key === 'sync.webdav.syncSettings' && isSyncUserApis === undefined) {
      updateSetting({
        'sync.webdav.syncSettings': enable,
        'sync.webdav.syncUserApis': isSyncSettings,
      })
      return
    }
    updateSetting({ [key]: enable })
  }

  const runTask = useCallback(async (task: ScreenTask, worker: () => Promise<void>) => {
    if (activeTask.current || getWebDAVSyncStatus().busy) return
    activeTask.current = task
    setScreenTask(task)
    try {
      await worker()
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error)
      toast(t(task === 'test' ? 'setting_sync_webdav_test_failed' : 'setting_sync_webdav_action_failed', { reason }), 'long')
    } finally {
      activeTask.current = null
      setScreenTask(null)
    }
  }, [t])

  const handleTestConnection = useCallback(() => runTask('test', async () => {
    await testConnection()
    toast(t('setting_sync_webdav_test_ok'))
  }), [runTask, t])

  const openConflicts = () => {
    if (!activeTask.current && !getWebDAVSyncStatus().busy) conflictDialog.current?.setVisible(true)
  }

  const applyConflicts = (choices: Record<string, 'local' | 'remote'>, revision: number) => {
    if (getWebDAVSyncStatus().pendingRevision !== revision) return
    void runTask('sync', async () => {
      await resolveWebDAVSync(choices)
      if (!getWebDAVSyncStatus().pending.length) conflictDialog.current?.setVisible(false)
    })
  }

  const handleWebdavSettingChanged =
    (key: keyof LX.AppSetting) => (text: string, callback: (value: string) => void) => {
      updateSetting({ [key]: text })
      resetClient()
      callback(text)
    }

  const commitWebdav = (key: keyof LX.AppSetting) => (text: string) => {
    handleWebdavSettingChanged(key)(text, () => {})
  }

  const syncItems: CheckGridItem[] = [
    {
      key: 'lists',
      label: t('setting_backup_option_lists'),
      value: isSyncLists,
      onChange: setSyncOption('sync.webdav.syncLists'),
    },
    {
      key: 'playStats',
      label: t('setting_backup_option_play_stats'),
      value: isSyncPlayStats,
      onChange: setSyncOption('sync.webdav.syncPlayStats'),
    },
    {
      key: 'settings',
      label: t('setting_sync_webdav_system_settings'),
      value: isSyncSettings,
      onChange: setSyncOption('sync.webdav.syncSettings'),
    },
    {
      key: 'themes',
      label: t('setting_backup_option_themes'),
      value: isSyncThemes,
      onChange: setSyncOption('sync.webdav.syncThemes'),
    },
    {
      key: 'images',
      label: t('setting_backup_option_images'),
      value: isSyncImages,
      onChange: setSyncOption('sync.webdav.syncImages'),
    },
    {
      key: 'cookies',
      label: t('setting_backup_option_cookies'),
      value: isSyncCookies,
      onChange: setSyncOption('sync.webdav.syncCookies'),
    },
    {
      key: 'userApis',
      label: t('setting_sync_webdav_custom_sources'),
      value: isSyncUserApis ?? isSyncSettings,
      onChange: setSyncOption('sync.webdav.syncUserApis'),
    },
  ]

  return (
    <EnterBlock>
      <Section title={t('setting_sync')} index="02" count={4} sectionId="data_sync">
        <View style={{ paddingHorizontal: s(12), paddingTop: s(2), paddingBottom: s(4) }}>
          <AkField
            label={t('setting_sync_webdav_url')}
            value={webdavUrl}
            onCommit={commitWebdav('sync.webdav.url')}
            placeholder="https://example.com/webdav"
            icon="server"
            keyboardType="url"
          />
          <View style={{ flexDirection: 'row' }}>
            <View style={{ flex: 1, marginRight: s(8) }}>
              <AkField
                label={t('setting_sync_webdav_username')}
                value={webdavUsername}
                onCommit={commitWebdav('sync.webdav.username')}
                placeholder={t('setting_sync_webdav_username_placeholder')}
                icon="artist"
              />
            </View>
            <View style={{ flex: 1 }}>
              <AkField
                label={t('setting_sync_webdav_password')}
                value={webdavPassword}
                onCommit={commitWebdav('sync.webdav.password')}
                placeholder={t('setting_sync_webdav_password_placeholder')}
                icon="sync-password"
                secure
              />
            </View>
          </View>
          <AkField
            label={t('setting_sync_webdav_path')}
            value={webdavPath}
            onCommit={commitWebdav('sync.webdav.path')}
            placeholder={t('setting_sync_webdav_path_placeholder')}
            icon="folder"
            keyboardType="url"
          />
          <View style={{ flexDirection: 'row', gap: s(8), marginTop: s(6) }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AkButton
                size="sm"
                stretch
                variant="primary"
                disabled={disabled}
                accessibilityLabel={t('setting_sync_webdav_sync_now')}
                onPress={() => { void runTask('sync', manualSyncBackup) }}
              >
                {t(active === 'sync' ? 'setting_sync_webdav_syncing' : 'setting_sync_webdav_sync_now')}
              </AkButton>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AkButton
                size="sm"
                stretch
                disabled={disabled}
                accessibilityLabel={t('setting_sync_webdav_test')}
                onPress={() => { void handleTestConnection() }}
              >
                {t(active === 'test' ? 'setting_sync_webdav_testing' : 'setting_sync_webdav_test')}
              </AkButton>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: s(8), marginTop: s(8) }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AkButton
                size="sm"
                stretch
                disabled={disabled}
                accessibilityLabel={t('setting_data_upload_now')}
                onPress={() => { void runTask('upload', manualUploadBackup) }}
              >
                {t(active === 'upload' ? 'setting_sync_webdav_uploading' : 'setting_data_upload_now')}
              </AkButton>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AkButton
                size="sm"
                stretch
                disabled={disabled}
                accessibilityLabel={t('setting_data_download_now')}
                onPress={() => { void runTask('download', manualDownloadBackup) }}
              >
                {t(active === 'download' ? 'setting_sync_webdav_downloading' : 'setting_data_download_now')}
              </AkButton>
            </View>
          </View>
          <Text size={11} color={ak.fgSecondary} style={{ marginTop: s(6) }}>
            {t(isSyncLists || isSyncCookies || (isSyncUserApis ?? isSyncSettings)
              ? 'setting_sync_webdav_sync_scope_hint'
              : 'setting_sync_webdav_backup_scope_hint')}
          </Text>
          {sync.pending.length || sync.failures.length ? (
            <ProgressRow
              label={pendingGroups
                ? t('setting_sync_webdav_conflict_pending', { count: pendingGroups })
                : t('setting_sync_webdav_failed_status')}
              info={sync.failures[0]}
              actionLabel={pendingGroups ? t('setting_sync_webdav_conflict_handle') : undefined}
              disabled={disabled}
              onPress={openConflicts}
            />
          ) : null}
          <FrequencySlider
            label={t('setting_sync_webdav_frequency')}
            value={effectiveFrequency}
            onChange={(id) => {
              updateSetting({
                'sync.webdav.autoSync': id !== 'off',
                'sync.webdav.autoSyncFrequency':
                  id as LX.AppSetting['sync.webdav.autoSyncFrequency'],
              })
            }}
          />
        </View>

        <CheckGrid items={syncItems} />

        <IsEnable host={host} setHost={setHost} />
        <History setHost={setHost} />
      </Section>
      <WebDAVConflictDialog
        ref={conflictDialog}
        pending={sync.pending}
        revision={sync.pendingRevision}
        disabled={disabled}
        onApply={applyConflicts}
      />
    </EnterBlock>
  )
})
