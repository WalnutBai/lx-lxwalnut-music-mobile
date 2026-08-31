import { memo, useState, useCallback, useMemo, useEffect } from 'react'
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
import {
  triggerWebDAVSync,
  manualUploadSettingsAndApis,
  manualDownloadSettingsAndApis,
  manualUploadLists,
  manualDownloadLists,
} from '@/core/sync/webdavSync'
import IsEnable from '@/screens/Home/Views/Setting/settings/Sync/IsEnable.tsx'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const isSyncLists = useSettingValue('sync.webdav.syncLists')
  const isSyncPlayStats = useSettingValue('sync.webdav.syncPlayStats')
  const isSyncDownloadTasks = useSettingValue('sync.webdav.syncDownloadTasks')
  const webdavUrl = useSettingValue('sync.webdav.url')
  const webdavUsername = useSettingValue('sync.webdav.username')
  const webdavPassword = useSettingValue('sync.webdav.password')
  const webdavPath = useSettingValue('sync.webdav.path')

  const lastSyncTimeLists = useSettingValue('sync.webdav.lastSyncTimeLists')

  const [isTesting, setIsTesting] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [isUploadingLists, setIsUploadingLists] = useState(false)
  const [isDownloadingLists, setIsDownloadingLists] = useState(false)
  const [host, setHost] = useState('')

  useEffect(() => {
    void getSyncHost().then(setHost)
  }, [])

  const lastSyncTimeListsStr = useMemo(() => {
    return lastSyncTimeLists ? dateFormat(lastSyncTimeLists, 'Y-M-D h:m:s') : '从未'
  }, [lastSyncTimeLists])


  const handleEnableListSync = (enable: boolean) => {
    updateSetting({ 'sync.webdav.syncLists': enable })
  }

  const handleEnablePlayStatsSync = (enable: boolean) => {
    updateSetting({ 'sync.webdav.syncPlayStats': enable })
  }

  const handleEnableDownloadTasksSync = (enable: boolean) => {
    updateSetting({ 'sync.webdav.syncDownloadTasks': enable })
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

  const handleSyncNow = useCallback(async () => {
    if (isSyncing) return
    setIsSyncing(true)
    try {
      await triggerWebDAVSync(true)
    } finally {
      setIsSyncing(false)
    }
  }, [isSyncing])

  const handleUpload = useCallback(async () => {
    if (isUploading) return
    setIsUploading(true)
    await manualUploadSettingsAndApis()
    setIsUploading(false)
  }, [isUploading])

  const handleDownload = useCallback(async () => {
    if (isDownloading) return
    setIsDownloading(true)
    await manualDownloadSettingsAndApis()
    setIsDownloading(false)
  }, [isDownloading])

  const handleUploadLists = useCallback(async () => {
    if (isUploadingLists) return
    setIsUploadingLists(true)
    await manualUploadLists()
    setIsUploadingLists(false)
  }, [isUploadingLists])

  const handleDownloadLists = useCallback(async () => {
    if (isDownloadingLists) return
    setIsDownloadingLists(true)
    await manualDownloadLists()
    setIsDownloadingLists(false)
  }, [isDownloadingLists])

  const handleWebdavSettingChanged =
    (key: keyof LX.AppSetting) => (text: string, callback: (value: string) => void) => {
      updateSetting({ [key]: text })
      resetClient()
      callback(text)
    }

  return (
    <Section title={t('setting_sync')} sectionId="setting_sync">
      <SubTitle title="WebDAV 同步">
        <View>
          <CheckBoxItem
            check={isSyncLists}
            label="自动同步歌单"
            helpDesc="自动同步歌单会同步歌单、听歌统计及下载任务，如果有不需要的可以自行关闭"
            onChange={handleEnableListSync}
          />
          <View style={styles.btnRow}>
            <CheckBoxItem
              check={isSyncPlayStats}
              label="听歌统计"
              onChange={handleEnablePlayStatsSync}
            />
            <CheckBoxItem
              check={isSyncDownloadTasks}
              label="下载任务"
              onChange={handleEnableDownloadTasksSync}
            />
          </View>
        </View>

        <View style={styles.webdavFields}>
          <InputItem
            label="服务器地址"
            value={webdavUrl}
            onChanged={handleWebdavSettingChanged('sync.webdav.url')}
            placeholder="https://example.com/webdav"
            compact
            prefix={<SvgIcon name="server" size={20} color={theme['c-font-label']} />}
          />
          <InputItem
            label="用户名"
            value={webdavUsername}
            onChanged={handleWebdavSettingChanged('sync.webdav.username')}
            placeholder="请输入用户名"
            compact
            prefix={<SvgIcon name="artist" size={20} color={theme['c-font-label']} />}
          />
          <InputItem
            label="密码"
            value={webdavPassword}
            onChanged={handleWebdavSettingChanged('sync.webdav.password')}
            placeholder="请输入密码"
            compact
            prefix={<SvgIcon name="sync-password" size={20} color={theme['c-font-label']} />}
          />
          <InputItem
            label="同步路径"
            value={webdavPath}
            onChanged={handleWebdavSettingChanged('sync.webdav.path')}
            placeholder="例如: /LX_Music/"
            compact
            prefix={<SvgIcon name="folder" size={20} color={theme['c-font-label']} />}
          />

          <View style={styles.btnRow}>
            <Button onPress={handleTestConnection} disabled={isTesting}>
              {isTesting ? '测试中...' : '测试连接'}
            </Button>
            <Button onPress={handleSyncNow} disabled={isSyncing}>
              {isSyncing ? '同步中...' : '立即同步歌单'}
            </Button>
          </View>

          <View style={styles.btnRow}>
            <Button onPress={handleUpload} disabled={isUploading}>
              {isUploading ? '上传中...' : '上传设置与音源'}
            </Button>
            <Button onPress={handleDownload} disabled={isDownloading}>
              {isDownloading ? '下载中...' : '下载设置与音源'}
            </Button>
          </View>

          <View style={styles.btnRow}>
            <Button onPress={handleUploadLists} disabled={isUploadingLists}>
              {isUploadingLists ? '上传中...' : '上传歌单'}
            </Button>
            <Button onPress={handleDownloadLists} disabled={isDownloadingLists}>
              {isDownloadingLists ? '下载中...' : '下载歌单'}
            </Button>
          </View>

          <Text style={styles.lastSyncText} size={12} color={theme['c-font-label']}>
            上次歌单同步时间: {lastSyncTimeListsStr}
          </Text>
        </View>
      </SubTitle>

      <IsEnable host={host} setHost={setHost} />
      <History setHost={setHost} />
    </Section>
  )
})

const styles = createStyle({
  webdavFields: {
    marginLeft: -20,
  },
  btnRow: {
    flexDirection: 'row',
    paddingLeft: 25,
    marginTop: 5,
    marginBottom: 10,
  },
  lastSyncText: {
    paddingLeft: 25,
    marginTop: 5,
  },
})
