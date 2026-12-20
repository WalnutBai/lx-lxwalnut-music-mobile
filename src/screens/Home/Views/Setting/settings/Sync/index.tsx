import { memo, useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'
import { getSyncHost } from '@/utils/data'
import { testConnection, resetClient } from '@/utils/webdav'
import { manualDownloadBackup, manualUploadBackup } from '@/core/sync/webdavSync'
import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import AkButton from '../../prts/AkButton'
import { useAk } from '../../prts/useAk'
import AkField from './AkField'
import FrequencySlider from './FrequencySlider'
import IsEnable from './IsEnable'
import History from './History'
import CheckGrid, { type CheckGridItem } from '../Backup/CheckGrid'

export default memo(() => {
  const t = useI18n()
  const { s } = useAk()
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

  const [isTesting, setIsTesting] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [host, setHost] = useState('')

  useEffect(() => {
    void getSyncHost().then(setHost)
  }, [])

  const effectiveFrequency = isAutoSync ? autoSyncFrequency : 'off'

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
            <View style={{ flex: 1 }}>
              <AkButton
                size="sm"
                stretch
                disabled={isUploading}
                accessibilityLabel={t('setting_data_upload_now')}
                onPress={() => {
                  void handleUpload()
                }}
              >
                {t('setting_data_upload_now')}
              </AkButton>
            </View>
            <View style={{ flex: 1 }}>
              <AkButton
                size="sm"
                stretch
                disabled={isDownloading}
                accessibilityLabel={t('setting_data_download_now')}
                onPress={() => {
                  void handleDownload()
                }}
              >
                {t('setting_data_download_now')}
              </AkButton>
            </View>
            <View style={{ flex: 1 }}>
              <AkButton
                size="sm"
                stretch
                disabled={isTesting}
                accessibilityLabel={t('setting_sync_webdav_test')}
                onPress={() => {
                  void handleTestConnection()
                }}
              >
                {t('setting_sync_webdav_test')}
              </AkButton>
            </View>
          </View>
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
    </EnterBlock>
  )
})
