import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'
import {
  clearWebDAVSyncProgress,
  getWebDAVSyncStatus,
  loadWebDAVSyncStatus,
  manualDownloadBackup,
  manualSyncBackup,
  manualUploadBackup,
  resolveWebDAVSync,
  setWebDAVConflictDialogOpen,
  subscribeWebDAVSyncStatus,
  setIgnoredWebDAVSetting,
} from '@/core/sync/webdavSync'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { isWebDAVIgnoreItem } from '@/core/sync/syncHelpers'
import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import AkButton from '../../prts/AkButton'
import AkRow from '../../prts/AkRow'
import AkSwitch from '../../prts/AkSwitch'
import { useAk } from '../../prts/useAk'
import IsEnable from './IsEnable'
import CheckGrid, { type CheckGridItem } from '../Backup/CheckGrid'
import Select from '../../components/Select'
import ProgressRow from './ProgressRow'
import SyncProgress from './SyncProgress'
import WebDAVConflictDialog, { groupConflicts } from './WebDAVConflictDialog'
import WebDAVIgnoreList from './WebDAVIgnoreList'
import WebDAVConfigDialog, { type WebDAVConfigDialogType } from './WebDAVConfigDialog'

type ScreenTask = 'sync' | 'upload' | 'download'

export default memo(() => {
  const t = useI18n()
  const { s } = useAk()
  const isAutoSync = useSettingValue('sync.webdav.autoSync')
  const autoSyncFrequency = useSettingValue('sync.webdav.autoSyncFrequency')
  const isSyncLists = useSettingValue('sync.webdav.syncLists')
  const isSyncPlayStats = useSettingValue('sync.webdav.syncPlayStats')
  const isSyncSettings = useSettingValue('sync.webdav.syncSettings')
  const isSyncUserApis = useSettingValue('sync.webdav.syncUserApis')
  const isSyncCookies = useSettingValue('sync.webdav.syncCookies')
  const savedIgnored = useSettingValue('sync.webdav.ignoredSettings')
  const [ignoreBeforeSave, setIgnoreBeforeSave] = useState<string[] | null>(null)
  const ignoredSettings = ignoreBeforeSave ?? [...new Set((savedIgnored ?? []).filter(isWebDAVIgnoreItem))]
  const [ignoreOpen, setIgnoreOpen] = useState(false)

  const [screenTask, setScreenTask] = useState<ScreenTask | null>(null)
  const activeTask = useRef<ScreenTask | null>(null)
  const [sync, setSync] = useState(getWebDAVSyncStatus)
  const conflictDialog = useRef<ConfirmAlertType>(null)
  const configDialog = useRef<WebDAVConfigDialogType>(null)
  const ignoredDialog = useRef<ConfirmAlertType>(null)

  useEffect(() => {
    clearWebDAVSyncProgress()
    const refresh = () => setSync(getWebDAVSyncStatus())
    const unsubscribe = subscribeWebDAVSyncStatus(refresh)
    refresh()
    void loadWebDAVSyncStatus().then(refresh, refresh)
    return () => {
      setWebDAVConflictDialogOpen(false)
      unsubscribe()
    }
  }, [])

  const active = screenTask ?? sync.busy
  const disabled = active !== null
  const pendingGroups = groupConflicts(sync.pending).size

  const setSyncOption = (key: keyof LX.AppSetting) => (enable: boolean) => {
    updateSetting({ [key]: enable })
  }

  const runTask = useCallback(async (task: ScreenTask, worker: () => Promise<void>) => {
    if (activeTask.current || getWebDAVSyncStatus().busy) return
    activeTask.current = task
    setScreenTask(task)
    clearWebDAVSyncProgress()
    try {
      await worker()
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error)
      toast(t('setting_sync_webdav_action_failed', { reason }), 'long')
    } finally {
      activeTask.current = null
      setScreenTask(null)
    }
  }, [t])

  const openConflicts = () => {
    if (activeTask.current || getWebDAVSyncStatus().busy) return
    setWebDAVConflictDialogOpen(true)
    conflictDialog.current?.setVisible(true)
  }

  const closeConflicts = () => {
    conflictDialog.current?.setVisible(false)
    setWebDAVConflictDialogOpen(false)
  }

  const applyConflicts = (choices: Record<string, 'local' | 'remote'>, revision: number) => {
    closeConflicts()
    if (getWebDAVSyncStatus().pendingRevision !== revision) return
    void runTask('sync', async () => {
      await resolveWebDAVSync(choices, revision)
    })
  }

  const changeIgnore = async (id: string, ignored: boolean, revision?: number) => {
    if (activeTask.current || getWebDAVSyncStatus().busy) return
    setIgnoreBeforeSave(ignoredSettings)
    try {
      const result = await setIgnoredWebDAVSetting(id, ignored, revision)
      if (!result) return
      if (revision !== undefined) {
        toast(t(ignored ? 'setting_sync_webdav_ignored_local' : 'setting_sync_webdav_ignore_restored'))
        if (ignored && !getWebDAVSyncStatus().pending.length) conflictDialog.current?.setVisible(false)
      }
      return result
    } catch {
      toast(t('setting_sync_webdav_ignore_save_failed'), 'long')
    } finally {
      setIgnoreBeforeSave(null)
    }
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
      key: 'userApis',
      label: t('setting_sync_webdav_custom_sources'),
      value: isSyncUserApis,
      onChange: setSyncOption('sync.webdav.syncUserApis'),
    },
    {
      key: 'cookies',
      label: t('setting_backup_option_cookies'),
      value: isSyncCookies,
      onChange: setSyncOption('sync.webdav.syncCookies'),
    },
  ]
  const frequencyOptions = [
    { id: 'realtime', label: t('setting_sync_webdav_frequency_realtime') },
    { id: 'startup', label: t('setting_sync_webdav_frequency_startup') },
    { id: 'daily', label: t('setting_sync_webdav_frequency_daily') },
    { id: 'weekly', label: t('setting_sync_webdav_frequency_weekly') },
  ]

  return (
    <EnterBlock>
      <Section title={t('setting_sync_webdav')} index="02" count={4} sectionId="data_sync">
        <View style={{ paddingHorizontal: s(12), paddingTop: s(2), paddingBottom: s(4) }}>
          <ProgressRow
            label={t('setting_sync_webdav_config')}
            actionLabel={t('setting_sync_webdav_edit_config')}
            onPress={() => configDialog.current?.open()}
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
                accessibilityLabel={t('setting_sync_webdav_overwrite_remote')}
                onPress={() => { void runTask('upload', manualUploadBackup) }}
              >
                {t(active === 'upload' ? 'setting_sync_webdav_uploading' : 'setting_sync_webdav_overwrite_remote')}
              </AkButton>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AkButton
                size="sm"
                stretch
                disabled={disabled}
                accessibilityLabel={t('setting_sync_webdav_overwrite_local')}
                onPress={() => { void runTask('download', manualDownloadBackup) }}
              >
                {t(active === 'download' ? 'setting_sync_webdav_downloading' : 'setting_sync_webdav_overwrite_local')}
              </AkButton>
            </View>
          </View>
          {sync.progress ? <SyncProgress progress={sync.progress} /> : null}
          {sync.pending.length || sync.failures.length ? (
            <View
              style={{
                marginTop: s(8),
                paddingHorizontal: s(10),
                paddingVertical: s(8),
                borderRadius: s(10),
                borderWidth: 0.5,
                borderColor: ak.borderSubtle,
                backgroundColor: ak.surface,
              }}
            >
              <ProgressRow
                label={pendingGroups
                  ? t('setting_sync_webdav_conflict_pending', { count: pendingGroups })
                  : t('setting_sync_webdav_failed_status')}
                info={sync.failures[0]}
                actionLabel={pendingGroups ? t('setting_sync_webdav_conflict_handle') : undefined}
                disabled={disabled}
                onPress={openConflicts}
              />
            </View>
          ) : null}
        </View>

        <CheckGrid items={syncItems} />
        <View style={{ paddingHorizontal: s(12) }}>
          <ProgressRow
            label={t('setting_sync_webdav_ignored_count', { count: ignoredSettings.length })}
            actionLabel={t('setting_sync_webdav_ignore_manage')}
            onPress={() => {
              setIgnoreOpen(true)
              ignoredDialog.current?.setVisible(true)
            }}
          />
        </View>
        <AkRow
          label={t('setting_sync_webdav_auto')}
          active={isAutoSync}
          right={<AkSwitch value={isAutoSync} onChange={setSyncOption('sync.webdav.autoSync')} />}
        />
        <AkRow
          label={t('setting_sync_webdav_frequency')}
          last
          disabled={!isAutoSync}
          right={
            <Select
              options={frequencyOptions}
              activeId={autoSyncFrequency}
              disabled={!isAutoSync}
              minWidth={140}
              onSelect={(id) => {
                updateSetting({ 'sync.webdav.autoSyncFrequency': id as LX.AppSetting['sync.webdav.autoSyncFrequency'] })
              }}
            />
          }
        />
      </Section>
      <Section title={t('setting_sync_service')} index="03" count={2} sectionId="data_sync_service">
        <IsEnable />
      </Section>
      <WebDAVConfigDialog ref={configDialog} />
      <WebDAVConflictDialog
        ref={conflictDialog}
        pending={sync.pending}
        revision={sync.pendingRevision}
        disabled={disabled}
        onApply={applyConflicts}
        onClose={() => { setWebDAVConflictDialogOpen(false) }}
        onIgnore={(id: string, revision: number) => changeIgnore(id, true, revision)}
      />
      <ConfirmAlert
        ref={ignoredDialog}
        title={t('setting_sync_webdav_ignore_title', { count: ignoredSettings.length })}
        cancelText={t('setting_data_done')}
        showConfirm={false}
        onHide={() => setIgnoreOpen(false)}
        width="90%"
      >
        {ignoreOpen ? <WebDAVIgnoreList ignored={ignoredSettings} disabled={disabled}
          onChange={(id, value) => { void changeIgnore(id, value) }} /> : null}
      </ConfirmAlert>
    </EnterBlock>
  )
})
