import { memo, useRef } from 'react'
import { Pressable } from 'react-native'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import Text from '@/components/common/Text'
import { toast } from '@/utils/tools'
import RNFetchBlob from 'rn-fetch-blob'
import { AkRow, useAk } from '../../prts'

export default memo(() => {
  const t = useI18n()
  const { ak } = useAk()
  const downloadPath = useSettingValue('download.path')
  const fileSelectRef = useRef<FileSelectType>(null)

  const defaultDownloadPath = RNFetchBlob.fs.dirs.MusicDir + '/LX-X Music'

  const handleSelectPath = () => {
    fileSelectRef.current?.show(
      {
        title: t('setting_download_path_select'),
        dirOnly: true,
      },
      (path) => {
        if (!path) return
        updateSetting({ 'download.path': path })
        toast(t('setting_download_path_set_success'))
      }
    )
  }

  const handleResetPath = () => {
    updateSetting({ 'download.path': '' })
    toast(t('setting_download_path_reset_success'))
  }

  return (
    <>
      <AkRow
        label={t('setting_download_path')}
        desc={downloadPath || defaultDownloadPath}
        onPress={handleSelectPath}
        right={
          <Pressable
            onPress={handleResetPath}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t('setting_download_path_default')}
          >
            <Text size={11} color={downloadPath ? ak.accent : ak.fgSubtle}>
              {t('setting_download_path_default')}
            </Text>
          </Pressable>
        }
      />
      <FileSelect ref={fileSelectRef} />
    </>
  )
})
