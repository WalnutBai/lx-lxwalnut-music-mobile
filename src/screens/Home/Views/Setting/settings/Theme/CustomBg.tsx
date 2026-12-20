import { memo, useRef } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import { createStyle, toast } from '@/utils/tools'
import Text from '@/components/common/Text'
import AkButton from '../../prts/AkButton'
import { useAk } from '../../prts/useAk'
import { privateStorageDirectoryPath, mkdir, copyFile, unlink, existsFile } from '@/utils/fs'

const BG_PIC_DIR = privateStorageDirectoryPath + '/backgrounds'

export default memo(() => {
  const customBgPath = useSettingValue('theme.customBgPicPath')
  const fileSelectRef = useRef<FileSelectType>(null)
  const { ak, s } = useAk()

  const handleSelectPath = () => {
    fileSelectRef.current?.show(
      {
        title: '选择背景图片',
        dirOnly: false,
        filter: ['jpg', 'jpeg', 'png', 'webp'],
      },
      async (path) => {
        if (!path) return

        try {
          await mkdir(BG_PIC_DIR)

          if (customBgPath && customBgPath.startsWith('file://' + BG_PIC_DIR)) {
            if (await existsFile(customBgPath.replace('file://', ''))) {
              await unlink(customBgPath.replace('file://', ''))
            }
          }
          const extension = path.split('.').pop()?.split('?')[0] || 'jpg'
          const newFileName = `bg_${Date.now()}.${extension}`
          const newPath = `${BG_PIC_DIR}/${newFileName}`
          await copyFile(path, newPath)
          updateSetting({ 'theme.customBgPicPath': `file://${newPath}` })
          global.app_event.webdavSyncChanged('images')
          toast('背景设置成功')
        } catch (error: any) {
          console.error(
            '[UI][custom_bg] set_background_image_failed:',
            error instanceof Error ? error.message : error
          )
          toast(`设置背景图片失败: ${error.message}`, 'long')
        }
      }
    )
  }

  const handleClearPath = async () => {
    if (customBgPath && customBgPath.startsWith('file://' + BG_PIC_DIR)) {
      try {
        if (await existsFile(customBgPath.replace('file://', ''))) {
          await unlink(customBgPath.replace('file://', ''))
        }
      } catch (e) {
        console.error(
          '[UI][custom_bg] delete_old_background_image_failed:',
          e instanceof Error ? e.message : e
        )
      }
    }
    updateSetting({ 'theme.customBgPicPath': '' })
    global.app_event.webdavSyncChanged('images')
  }

  return (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(12),
          paddingVertical: s(4),
        }}
      >
        <Text size={15} color={ak.fg} numberOfLines={1} style={{ fontWeight: '500', flex: 1 }}>
          自定义背景
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(8) }}>
          <AkButton size="sm" onPress={handleSelectPath}>
            选择图片
          </AkButton>
          <AkButton size="sm" onPress={handleClearPath}>
            清除背景
          </AkButton>
        </View>
      </View>
      <FileSelect ref={fileSelectRef} />
    </>
  )
})

const styles = createStyle({
  path: {
    marginBottom: 10,
  },
  btns: {
    flexDirection: 'row',
  },
})
