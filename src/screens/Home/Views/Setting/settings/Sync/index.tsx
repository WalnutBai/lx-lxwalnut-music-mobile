import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import Text from '@/components/common/Text'
import Section from '../../components/Section'
import SubTitle from '../../components/SubTitle'
import InputItem from '../../components/InputItem'
import Button from '../../components/Button'
import CheckBoxItem from '../../components/CheckBoxItem'
import History from './History'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { createStyle, toast } from '@/utils/tools'
import { dateFormat } from '@/utils/common'
import { useTheme } from '@/store/theme/hook'
import { SvgIcon } from '@/components/common/SvgIcon'
import { getSyncHost } from '@/utils/data'
import { testConnection, resetClient } from '@/utils/webdav'
import { manualDownloadBackup, manualUploadBackup } from '@/core/sync/webdavSync'
import IsEnable from '@/screens/Home/Views/Setting/settings/Sync/IsEnable.tsx'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const isAutoSync = useSettingValue('sync.webdav.autoSync')
  const autoSyncFrequency = useSettingValue('sync.webdav.autoSyncFrequency')
  const isSyncLists = useSettingValue('sync.webdav.syncLists')
  const isSyncPlayStats = useSettingValue('sync.webdav.syncPlayStats')
  const isSyncDownloadTasks = useSettingValue('sync.webdav.syncDownloadTasks')
  const isSyncSettings = useSettingValue('sync.webdav.syncSettings')
  const isSyncThemes = useSettingValue('sync.webdav.syncThemes')
  const isSyncImages = useSettingValue('sync.webdav.syncImages')
  const isSyncCookies = useSettingValue('sync.webdav.syncCookies')
  const isSyncWebAccounts = useSettingValue('sync.webdav.syncWebAccounts')
  const webdavUrl = useSettingValue('sync.webdav.url')
  const webdavUsername = useSettingValue('sync.webdav.username')
  const webdavPassword = useSettingValue('sync.webdav.password')
  const webdavPath = useSettingValue('sync.webdav.path')
  const lastSyncTime = useSettingValue('sync.webdav.lastSyncTimeLists')
  const frequencyOptions = [
    ['realtime', '实时更新'],
    ['startup', '每次启动更新'],
    ['daily', '每天更新一次'],
    ['weekly', '每周更新一次'],
  ] as const

  const [isTesting, setIsTesting] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [host, setHost] = useState('')

  useEffect(() => {
    void getSyncHost().then(setHost)
  }, [])

  const lastSyncTimeStr = useMemo(
    () => (lastSyncTime ? dateFormat(lastSyncTime, 'Y-M-D h:m:s') : '从未'),
    [lastSyncTime]
  )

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

  return (
    <Section title={t('setting_sync')} sectionId="setting_sync">
      <SubTitle title={t('setting_sync_webdav')}>
        <View style={styles.syncOptions}>
          <View style={styles.syncOptionFull}>
            <CheckBoxItem
              check={isAutoSync}
              label={t('setting_sync_webdav_auto')}
              onChange={setSyncOption('sync.webdav.autoSync')}
            />
          </View>
          <View style={styles.syncOptionFull}>
            <Text style={styles.frequencyTitle}>{t('setting_sync_webdav_frequency')}</Text>
            <View style={styles.frequencyOptions}>
              {frequencyOptions.map(([value, label]) => (
                <CheckBoxItem
                  key={value}
                  check={autoSyncFrequency === value}
                  onChange={() => updateSetting({ 'sync.webdav.autoSyncFrequency': value })}
                >
                  <Text numberOfLines={1} style={styles.syncOptionLabel}>
                    {label}
                  </Text>
                </CheckBoxItem>
              ))}
            </View>
          </View>
          <View style={styles.syncOption}>
            <CheckBoxItem check={isSyncLists} onChange={setSyncOption('sync.webdav.syncLists')}>
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.syncOptionLabel}>
                {t('setting_backup_option_lists')}
              </Text>
            </CheckBoxItem>
          </View>
          <View style={[styles.syncOption, styles.syncOptionSecond]}>
            <CheckBoxItem
              check={isSyncPlayStats}
              onChange={setSyncOption('sync.webdav.syncPlayStats')}
            >
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.syncOptionLabel}>
                {t('setting_backup_option_play_stats')}
              </Text>
            </CheckBoxItem>
          </View>
          <View style={styles.syncOption}>
            <CheckBoxItem
              check={isSyncDownloadTasks}
              onChange={setSyncOption('sync.webdav.syncDownloadTasks')}
            >
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.syncOptionLabel}>
                {t('setting_backup_option_download_tasks')}
              </Text>
            </CheckBoxItem>
          </View>
          <View style={[styles.syncOption, styles.syncOptionSecond]}>
            <CheckBoxItem
              check={isSyncSettings}
              onChange={setSyncOption('sync.webdav.syncSettings')}
            >
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.syncOptionLabel}>
                {t('setting_backup_option_settings')}
              </Text>
            </CheckBoxItem>
          </View>
          <View style={styles.syncOption}>
            <CheckBoxItem check={isSyncThemes} onChange={setSyncOption('sync.webdav.syncThemes')}>
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.syncOptionLabel}>
                {t('setting_backup_option_themes')}
              </Text>
            </CheckBoxItem>
          </View>
          <View style={[styles.syncOption, styles.syncOptionSecond]}>
            <CheckBoxItem check={isSyncImages} onChange={setSyncOption('sync.webdav.syncImages')}>
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.syncOptionLabel}>
                {t('setting_backup_option_images')}
              </Text>
            </CheckBoxItem>
          </View>
          <View style={styles.syncOption}>
            <CheckBoxItem check={isSyncCookies} onChange={setSyncOption('sync.webdav.syncCookies')}>
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.syncOptionLabel}>
                {t('setting_backup_option_cookies')}
              </Text>
            </CheckBoxItem>
          </View>
          <View style={[styles.syncOption, styles.syncOptionSecond]}>
            <CheckBoxItem
              check={isSyncWebAccounts}
              onChange={setSyncOption('sync.webdav.syncWebAccounts')}
            >
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.syncOptionLabel}>
                {t('setting_backup_option_web_accounts')}
              </Text>
            </CheckBoxItem>
          </View>
        </View>

        <View style={styles.webdavFields}>
          <InputItem
            label={t('setting_sync_webdav_url')}
            value={webdavUrl}
            onChanged={handleWebdavSettingChanged('sync.webdav.url')}
            placeholder="https://example.com/webdav"
            compact
            prefix={<SvgIcon name="server" size={20} color={theme['c-font-label']} />}
          />
          <InputItem
            label={t('setting_sync_webdav_username')}
            value={webdavUsername}
            onChanged={handleWebdavSettingChanged('sync.webdav.username')}
            placeholder={t('setting_sync_webdav_username_placeholder')}
            compact
            prefix={<SvgIcon name="artist" size={20} color={theme['c-font-label']} />}
          />
          <InputItem
            label={t('setting_sync_webdav_password')}
            value={webdavPassword}
            onChanged={handleWebdavSettingChanged('sync.webdav.password')}
            placeholder={t('setting_sync_webdav_password_placeholder')}
            compact
            prefix={<SvgIcon name="sync-password" size={24} color={theme['c-font-label']} />}
          />
          <InputItem
            label={t('setting_sync_webdav_path')}
            value={webdavPath}
            onChanged={handleWebdavSettingChanged('sync.webdav.path')}
            placeholder={t('setting_sync_webdav_path_placeholder')}
            compact
            prefix={<SvgIcon name="folder" size={20} color={theme['c-font-label']} />}
          />
        </View>

        <View style={styles.btnRow}>
          <Button onPress={handleTestConnection} disabled={isTesting}>
            {isTesting ? '测试中...' : '测试连接'}
          </Button>
          <Button onPress={handleUpload} disabled={isUploading}>
            {isUploading ? '上传中...' : '上传所选'}
          </Button>
          <Button onPress={handleDownload} disabled={isDownloading}>
            {isDownloading ? '下载中...' : '下载所选'}
          </Button>
        </View>

        <Text style={styles.lastSyncText} size={12} color={theme['c-font-label']}>
          上次 WebDAV 同步时间: {lastSyncTimeStr}
        </Text>
      </SubTitle>

      <IsEnable host={host} setHost={setHost} />
      <History setHost={setHost} />
    </Section>
  )
})

const styles = createStyle({
  syncOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginLeft: -25,
    marginBottom: 8,
  },
  syncOption: {
    width: '50%',
    minHeight: 30,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  syncOptionFull: {
    width: '100%',
    minHeight: 30,
    justifyContent: 'center',
  },
  syncOptionSecond: {
    width: '70%',
    marginLeft: '-20%',
  },
  frequencyTitle: {
    marginLeft: 25,
    marginBottom: 4,
  },
  frequencyOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  syncOptionLabel: {
    flexShrink: 1,
  },
  webdavFields: {
    marginLeft: -20,
  },
  btnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingLeft: 0,
    marginTop: 5,
    marginBottom: 10,
  },
  lastSyncText: {
    paddingLeft: 16,
    marginTop: 5,
  },
})
