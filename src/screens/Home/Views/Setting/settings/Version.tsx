import { memo, useState, useEffect, useCallback } from 'react'
import { StyleSheet, View } from 'react-native'

import Section from '../components/Section'
import SubTitle from '../components/SubTitle'
import Button from '../components/Button'
import { sizeFormate } from '@/utils'

import { useI18n } from '@/lang'
import { useVersionDownloadProgressUpdated, useVersionInfo } from '@/store/version/hook'
import Text from '@/components/common/Text'
import { checkUpdate, showModal } from '@/core/version'
import { openAnnouncement } from '@/core/announcement'
import IsAutoCheckUpdate from "@/screens/Home/Views/Setting/settings/Version/IsAutoCheckUpdate.tsx";

const currentVer = process.versions.app
export default memo(() => {
  const t = useI18n()
  const versionInfo = useVersionInfo()
  const displayVersion = versionInfo.version || currentVer
  const [title, setTitle] = useState('')
  const [tip, setTip] = useState('')
  const progress = useVersionDownloadProgressUpdated()
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)
  const [isLoadingAnnouncement, setIsLoadingAnnouncement] = useState(false)

  const handleOpenVersionModal = () => {
    showModal()
  }

  const handleCheckUpdate = useCallback(async () => {
    if (isCheckingUpdate) return
    setIsCheckingUpdate(true)
    try {
      await checkUpdate()
    } finally {
      setIsCheckingUpdate(false)
    }
  }, [isCheckingUpdate])

  const handleOpenAnnouncement = useCallback(async () => {
    if (isLoadingAnnouncement) return
    setIsLoadingAnnouncement(true)
    try {
      await openAnnouncement()
    } finally {
      setIsLoadingAnnouncement(false)
    }
  }, [isLoadingAnnouncement])

  useEffect(() => {
    if (versionInfo.isLatest) {
      setTitle(t('version_tip_latest'))
      setTip('')
    } else if (versionInfo.isUnknown) {
      setTitle(t('version_title_unknown'))
      setTip(t('version_tip_unknown'))
    } else {
      switch (versionInfo.status) {
        case 'downloading':
          setTitle(t('version_title_new'))
          setTip(
            t('version_btn_downloading', {
              total: sizeFormate(progress.total),
              current: sizeFormate(progress.current),
              progress: progress.total
                ? ((progress.current / progress.total) * 100).toFixed(2)
                : '0',
            })
          )
          break
        case 'downloaded':
          setTitle(t('version_title_update'))
          setTip('')
          break
        case 'checking':
          setTitle(t('version_title_checking'))
          setTip('')
          break
        case 'error':
          setTitle(t('version_title_failed'))
          setTip(t('version_tip_failed'))
          break
        // case 'idle':
        //   break
        default:
          setTitle(t('version_title_new'))
          setTip('')
          break
      }
    }
  }, [t, versionInfo, progress])

  return (
    <Section title={t('setting_version')} sectionId="setting_version">
      <SubTitle title={title}>
        <View style={styles.desc}>
          <Text size={14}>
            {t('version_label_latest_ver')}
            {versionInfo.newVersion?.version}
          </Text>
          <Text size={14}>
            {t('version_label_current_ver')}
            {displayVersion}
          </Text>
          {tip ? <Text size={14}>{tip}</Text> : null}
        </View>
        <View style={styles.btn}>
          <Button onPress={handleOpenVersionModal}>{t('setting_version_show_ver_modal')}</Button>
          <Button onPress={handleCheckUpdate} disabled={isCheckingUpdate}>
            {isCheckingUpdate ? '检查中...' : t('version_btn_check_update')}
          </Button>
          <Button onPress={handleOpenAnnouncement} disabled={isLoadingAnnouncement}>
            {isLoadingAnnouncement ? '获取中...' : t('version_btn_announcement')}
          </Button>
        </View>

        <IsAutoCheckUpdate />
      </SubTitle>
    </Section>
  )
})

const styles = StyleSheet.create({
  desc: {
    marginBottom: 8,
  },
  btn: {
    flexDirection: 'row',
  },
})
