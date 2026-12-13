import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'
import { dateFormat } from '@/utils/common'
import { getSyncHost } from '@/utils/data'
import { testConnection, resetClient } from '@/utils/webdav'
import { manualDownloadBackup, manualUploadBackup } from '@/core/sync/webdavSync'
import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import AkSwitch from '../../prts/AkSwitch'
import { useAk } from '../../prts/useAk'
import AkGridCell, { AkGrid } from '../../prts/AkGridCell'
import ProgressRow from './ProgressRow'
import SubLabel from '../Backup/SubLabel'
import CheckGrid, { type CheckGridItem } from '../Backup/CheckGrid'
import AkField from './AkField'
import FrequencyPicker from './FrequencyPicker'
import IsEnable from './IsEnable'
import History from './History'

const FREQUENCY_OPTIONS = [
  { id: 'realtime', label: '实时更新' },
  { id: 'startup', label: '每次启动更新' },
  { id: 'daily', label: '每天更新一次' },
  { id: 'weekly', label: '每周更新一次' },
] as const

export default memo(() => {
  const t = useI18n()
  const { ak, s } = useAk()
  const isAutoSync = useSettingValue('sync.webdav.autoSync')
  const autoSyncFrequency = useSettingValue('sync.webdav.autoSyncFrequency')
  const isSyncLists = useSettingValue('sync.webdav.syncLists')
  const isSyncPlayStats = useSettingValue('sync.webdav.syncPlayStats')
  const isSyncDownloadTasks = useSettingValue('sync.webdav.syncDownloadTasks')
  const isSyncSettings = useSettingValue('sync.webdav.syncSettings')
  const isSyncThemes = useSettingValue('sync.webdav.syncThemes')
  const isSyncImages = useSettingValue('sync.webdav.syncImages')
  const isSyncCookies = useSettingValue('sync.webdav.syncCookies')
  const webdavUrl = useSettingValue('sync.webdav.url')
  const webdavUsername = useSettingValue('sync.webdav.username')
  const webdavPassword = useSettingValue('sync.webdav.password')
  const webdavPath = useSettingValue('sync.webdav.path')
  const lastSyncTime = useSettingValue('sync.webdav.lastSyncTimeLists')

  const [isTesting, setIsTesting] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [host, setHost] = useState('')

  useEffect(() => {
    void getSyncHost().then(setHost)
  }, [])

  const frequencyLabel = useMemo(
    () => FREQUENCY_OPTIONS.find((item) => item.id === autoSyncFrequency)?.label ?? '',
    [autoSyncFrequency]
  )

  const lastSyncShort = useMemo(
    () => (lastSyncTime ? dateFormat(lastSyncTime, 'Y-M-D h:m').slice(5) : '从未'),
    [lastSyncTime]
  )

  const serverHost = useMemo(() => {
    if (!webdavUrl) return ''
    return webdavUrl.replace(/^https?:\/\//, '').split('/')[0]
  }, [webdavUrl])

  const setSyncOption = (key: keyof LX.AppSetting) => (enable: boolean) => {
    updateSetting({ [key]: enable })
  }

  const handleTestConnection = useCallback(async () => {
    if (isTesting) return
    setIsTesting(true)
    toast('正在测试连接...')
    try {
      await testConnection()
      toast('连接成功！')
    } catch (error: any) {
      toast(`连接失败: ${error.message}`, 'long')
    } finally {
      setIsTesting(false)
    }
  }, [isTesting])

  const handleUpload = useCallback(async () => {
    if (isUploading) return
    setIsUploading(true)
    try {
      await manualUploadBackup()
    } finally {
      setIsUploading(false)
    }
  }, [isUploading])

  const handleDownload = useCallback(async () => {
    if (isDownloading) return
    setIsDownloading(true)
    try {
      await manualDownloadBackup()
    } finally {
      setIsDownloading(false)
    }
  }, [isDownloading])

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
      key: 'downloadTasks',
      label: t('setting_backup_option_download_tasks'),
      value: isSyncDownloadTasks,
      onChange: setSyncOption('sync.webdav.syncDownloadTasks'),
    },
    {
      key: 'settings',
      label: t('setting_backup_option_settings'),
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
  ]

  return (
    <EnterBlock>
      <Section title={t('setting_sync')} titleEn="sync" index="02" count={4} sectionId="data_sync">
        <AkGrid>
          <AkGridCell
            label={t('setting_sync_webdav_auto')}
            labelEn="auto"
            active={isAutoSync}
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text
                  size={10}
                  color={ak.fgMuted}
                  numberOfLines={1}
                  style={{ marginRight: s(8), flexShrink: 1 }}
                >
                  {frequencyLabel}
                </Text>
                <AkSwitch value={isAutoSync} onChange={setSyncOption('sync.webdav.autoSync')} />
              </View>
            }
          />
          <AkGridCell
            label={t('setting_sync_webdav_test')}
            labelEn="ping"
            active={!!serverHost}
            disabled={isTesting}
            onPress={handleTestConnection}
            right={
              <Text
                size={10}
                color={ak.accent}
                numberOfLines={1}
                style={{ fontFamily: 'monospace' }}
              >
                {isTesting ? '...' : serverHost || t('setting_data_test_short')}
              </Text>
            }
          />
        </AkGrid>

        <ProgressRow
          label={t('setting_data_upload_now')}
          labelEn="upload"
          info={`${t('setting_data_last')} ${lastSyncShort}`}
          running={isUploading}
          actionLabel={t('setting_sync_webdav_upload')}
          onPress={handleUpload}
        />
        <ProgressRow
          label={t('setting_data_download_now')}
          labelEn="download"
          info={webdavPath || '/LX_Music/'}
          running={isDownloading}
          actionLabel={t('setting_sync_webdav_download')}
          onPress={handleDownload}
        />

        <SubLabel title={t('setting_sync_webdav')} titleEn="server" />
        <View style={{ paddingHorizontal: s(12), paddingTop: s(10), paddingBottom: s(4) }}>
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
          <FrequencyPicker
            label={t('setting_sync_webdav_frequency')}
            title={t('setting_sync_webdav_frequency')}
            value={autoSyncFrequency}
            options={FREQUENCY_OPTIONS}
            onChange={(id) => {
              updateSetting({
                'sync.webdav.autoSyncFrequency':
                  id as LX.AppSetting['sync.webdav.autoSyncFrequency'],
              })
            }}
            last
          />
        </View>

        <SubLabel title={t('setting_sync_webdav_scope')} titleEn="sync content" count="7 项" />
        <CheckGrid items={syncItems} />

        <SubLabel title={t('setting_sync_direct')} titleEn="direct link" />
        <IsEnable host={host} setHost={setHost} />
        <History setHost={setHost} />
      </Section>
    </EnterBlock>
  )
})
