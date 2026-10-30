import { memo, useCallback, useRef } from 'react'
import { View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'
import Text from '@/components/common/Text'
import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { privateStorageDirectoryPath, mkdir, copyFile, unlink, existsFile } from '@/utils/fs'

/*
  首页「展示图片」（壁纸卡）的写入口 —— 数据键 `home.featureWallpaperUri`。

  渲染侧在 **首页**：`screens/Home/Vertical/HomePage.tsx` 的 `WallpaperCard`（`:1028-1040`），
  它把这一项作为 `sections` 的第一项，所以卡在列表里、随内容滚走（下游 `HomeFeedContent.kt:616-625`
  2026-10-13 的刻意改动）；URI 为空时**根本不 push 这一项**，因此这里不需要写「未设置」空态图。

  选图流程与 `settings/Theme/CustomBg.tsx` 同构（同一个 `FileSelect` + 私有目录落盘 + 删旧图），
  只是目录与键不同：图片拷进 `privateStorageDirectoryPath + '/homeWallpaper'`，存的仍是 `file://` 绝对路径。

  ⚠️ 换图时先删旧文件：不清会在这个目录里越积越多，而这些图不进任何清理逻辑（与主题自定义背景同待遇）。
  ⚠️ 不做 `webdavSyncChanged` 广播：主题背景那份广播是为了触发图片同步，本键不在同步/备份白名单里
    （`core/sync/syncHelpers.ts` 的快照与排除表都没有它），发一个没人听的广播只会误导后面的人。
*/

const WALLPAPER_DIR = privateStorageDirectoryPath + '/homeWallpaper'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const wallpaperUri = useSettingValue('home.featureWallpaperUri')
  const fileSelectRef = useRef<FileSelectType>(null)

  const handleSelectPath = useCallback(() => {
    fileSelectRef.current?.show(
      {
        title: t('setting_home_wallpaper_pick'),
        dirOnly: false,
        filter: ['jpg', 'jpeg', 'png', 'webp'],
      },
      async (path) => {
        if (!path) return

        try {
          await mkdir(WALLPAPER_DIR)

          if (wallpaperUri && wallpaperUri.startsWith('file://' + WALLPAPER_DIR)) {
            if (await existsFile(wallpaperUri.replace('file://', ''))) {
              await unlink(wallpaperUri.replace('file://', ''))
            }
          }
          const extension = path.split('.').pop()?.split('?')[0] || 'jpg'
          const newPath = `${WALLPAPER_DIR}/wallpaper_${Date.now()}.${extension}`
          await copyFile(path, newPath)
          updateSetting({ 'home.featureWallpaperUri': `file://${newPath}` })
          toast(t('setting_home_wallpaper_set_ok'))
        } catch (error: any) {
          console.error('设置首页展示图片失败:', error instanceof Error ? error.message : error)
          toast(`${t('setting_home_wallpaper_set_failed')}: ${error.message}`, 'long')
        }
      }
    )
  }, [t, wallpaperUri])

  const handleClear = useCallback(async () => {
    if (wallpaperUri && wallpaperUri.startsWith('file://' + WALLPAPER_DIR)) {
      try {
        if (await existsFile(wallpaperUri.replace('file://', ''))) {
          await unlink(wallpaperUri.replace('file://', ''))
        }
      } catch (error) {
        console.error('删除旧首页图片失败:', error instanceof Error ? error.message : error)
      }
    }
    updateSetting({ 'home.featureWallpaperUri': '' })
  }, [wallpaperUri])

  return (
    <>
      <SubTitle title={t('setting_home_wallpaper')}>
        {wallpaperUri ? (
          <Text style={styles.path} size={12} color={theme['c-font-label']} numberOfLines={2}>
            {t('setting_home_wallpaper_current', { path: wallpaperUri })}
          </Text>
        ) : null}
        <Text style={styles.tip} size={12} color={theme['c-font-label']}>
          {t('setting_home_wallpaper_tip')}
        </Text>
        <View style={styles.btns}>
          <Button onPress={handleSelectPath}>{t('setting_home_wallpaper_pick')}</Button>
          <Button onPress={handleClear}>{t('setting_home_wallpaper_clear')}</Button>
        </View>
      </SubTitle>
      <FileSelect ref={fileSelectRef} />
    </>
  )
})

const styles = createStyle({
  path: {
    marginBottom: 6,
  },
  tip: {
    marginBottom: 10,
    lineHeight: 16,
    paddingRight: 25,
  },
  btns: {
    flexDirection: 'row',
  },
})
