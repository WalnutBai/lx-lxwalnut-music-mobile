import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, TouchableOpacity, type ImageSourcePropType } from 'react-native'
import { Navigation } from 'react-native-navigation'
import { setTheme } from '@/core/theme'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'

import SubTitle from '../../components/SubTitle'
import { BG_IMAGES, getAllThemes, type LocalTheme, importThemeFromFile, exportThemeToFile, removeTheme } from '@/theme/themes'
import Text from '@/components/common/Text'
import { createStyle, toast, confirmDialog } from '@/utils/tools'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { Icon } from '@/components/common/Icon'
import ImageBackground from '@/components/common/ImageBackground'
import { defaultHeaders } from '@/components/common/Image'
import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'
import settingState from '@/store/setting/state'
import { privateStorageDirectoryPath } from '@/utils/fs'

const useActive = (id: string) => {
  const activeThemeId = useSettingValue('theme.id')
  const isActive = useMemo(() => activeThemeId == id, [activeThemeId, id])
  return isActive
}

const ThemeItem = ({
  id,
  name,
  color,
  image,
  setTheme,
  showAll,
}: {
  id: string
  name: string
  color: string
  showAll: boolean
  image?: ImageSourcePropType
  setTheme: (id: string) => void
}) => {
  const theme = useTheme()
  const isActive = useActive(id)

  return showAll || isActive ? (
    <TouchableOpacity
      style={{ ...styles.item, width: scaleSizeH(ITEM_HEIGHT) }}
      activeOpacity={0.5}
      onPress={() => {
        setTheme(id)
      }}
    >
      <View
        style={{
          ...styles.colorContent,
          width: scaleSizeH(COLOR_ITEM_HEIGHT),
          borderColor: isActive ? color : 'transparent',
        }}
      >
        {image ? (
          <ImageBackground
            style={{
              ...styles.imageContent,
              width: scaleSizeH(IMAGE_HEIGHT),
              backgroundColor: color,
            }}
            imageStyle={{ borderRadius: 4 }}
            source={image}
            onLoad={() => console.log('[Theme] Thumbnail loaded:', JSON.stringify(image))}
            onError={(e) => console.error('[Theme] Thumbnail error:', e.nativeEvent, JSON.stringify(image))}
          />
        ) : (
          <View
            style={{
              ...styles.imageContent,
              width: scaleSizeH(IMAGE_HEIGHT),
              backgroundColor: color,
            }}
          ></View>
        )}
      </View>
      <Text
        style={styles.name}
        size={12}
        color={isActive ? color : theme['c-font']}
        numberOfLines={1}
      >
        {name}
      </Text>
    </TouchableOpacity>
  ) : null
}

const AddThemeItem = ({ onPress }: { onPress: () => void }) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={{ ...styles.item, width: scaleSizeH(ITEM_HEIGHT) }}
      activeOpacity={0.5}
      onPress={onPress}
    >
      <View
        style={{
          ...styles.colorContent,
          width: scaleSizeH(COLOR_ITEM_HEIGHT),
          borderColor: 'transparent',
          borderStyle: 'dashed',
          borderWidth: 1.5,
          backgroundColor: theme['c-primary-background'],
        }}
      >
        <View style={styles.imageContent}>
          <Text size={19} color={theme['c-primary-font']} style={{ includeFontPadding: false, lineHeight: scaleSizeH(IMAGE_HEIGHT) }}>{'+'}</Text>
        </View>
      </View>
    </TouchableOpacity>
  )
}

const MoreBtn = ({
  showAll,
  setShowAll,
}: {
  showAll: boolean
  setShowAll: (showAll: boolean) => void
}) => {
  const theme = useTheme()
  const t = useI18n()

  return (
    <TouchableOpacity
      style={styles.moreBtn}
      activeOpacity={0.5}
      onPress={() => {
        setShowAll(!showAll)
      }}
    >
      <Text size={14} color={theme['c-primary-font']} numberOfLines={1}>
        {t(showAll ? 'setting_basic_theme_more_btn_hide' : 'setting_basic_theme_more_btn_show')}
      </Text>
      <Icon name={showAll ? 'chevron-left' : 'chevron-right'} size={12} color={theme['c-primary-font']} />
    </TouchableOpacity>
  )
}

const ActionBtn = ({
  label,
  icon,
  onPress,
}: {
  label: string
  icon?: string
  onPress: () => void
}) => {
  const theme = useTheme()
  return (
    <TouchableOpacity style={styles.actionBtn} activeOpacity={0.5} onPress={onPress}>
      <View style={[styles.actionBtnInner, { backgroundColor: theme['c-button-background'] }]}>
        {icon ? <Icon name={icon} size={16} color={theme['c-button-font']} /> : null}
        <Text size={12} color={theme['c-button-font']} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </TouchableOpacity>
  )
}

interface ThemeInfo {
  themes: Readonly<LocalTheme[]>
  userThemes: LX.Theme[]
  dataPath: string
}
const initInfo: ThemeInfo = { themes: [], userThemes: [], dataPath: '' }
export default memo(() => {
  const [showAll, setShowAll] = useState(false)
  const t = useI18n()
  const [themeInfo, setThemeInfo] = useState(initInfo)
  const fileSelectRef = useRef<FileSelectType>(null)
  const choosePathRef = useRef<ChoosePathType>(null)
  const exportThemeIdRef = useRef<string>('')
  const activeThemeId = useSettingValue('theme.id')

  // 当前选中的自定义主题（编辑/导出/删除按钮操作对象）
  const activeUserTheme = useMemo(
    () => themeInfo.userThemes.find(t => t.id === activeThemeId),
    [themeInfo.userThemes, activeThemeId]
  )

  const setThemeId = useCallback((id: string) => {
    requestAnimationFrame(() => {
      setTheme(id)
    })
  }, [])

  const refreshThemes = useCallback(() => {
    void getAllThemes().then(setThemeInfo)
  }, [])

  useEffect(() => {
    refreshThemes()
  }, [refreshThemes])

  // 返回时刷新主题列表
  useEffect(() => {
    const subscription = Navigation.events().registerComponentDidAppearListener(({ componentId: appearedId }) => {
      const homeId = commonState.componentIds.find(c => c.name === 'home')?.id
      if (appearedId === homeId) {
        refreshThemes()
      }
    })
    return () => subscription.remove()
  }, [refreshThemes])

  // 新建主题
  const handleAddTheme = useCallback(() => {
    if (themeInfo.userThemes.length >= 10) {
      void confirmDialog({
        message: t('theme_max_tip'),
        confirmButtonText: t('dialog_confirm'),
        cancelButtonText: t('dialog_cancel'),
      })
      return
    }
    const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (componentId) {
      navigations.pushThemeEditorScreen(componentId)
    }
  }, [themeInfo.userThemes.length, t])

  // 编辑主题 — 仅操作自定义主题
  const handleEditTheme = useCallback(() => {
    if (!activeUserTheme) {
      toast(t('theme_edit_modal__select_user_theme') || '请先选择一个自定义主题')
      return
    }
    const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (componentId) {
      navigations.pushThemeEditorScreen(componentId, activeUserTheme.id)
    }
  }, [activeUserTheme, t])

  // 导出主题 — 操作当前选中的用户主题
  const handleExportTheme = useCallback(() => {
    if (!activeUserTheme) {
      toast(t('theme_edit_modal__select_user_theme') || '请先选择一个自定义主题')
      return
    }
    exportThemeIdRef.current = activeUserTheme.id
    choosePathRef.current?.show({
      title: t('theme_export_select_dir'),
      dirOnly: true,
    })
  }, [activeUserTheme, t])

  // 导出确认 - 写入文件
  const handleExportConfirm = useCallback(async (dirPath: string) => {
    const themeId = exportThemeIdRef.current
    if (!themeId) return
    const theme = themeInfo.userThemes.find(t => t.id === themeId)
    if (!theme) return
    try {
      const safeName = theme.name.replace(/[\/\\:*?"<>|]/g, '_') || 'theme'
      const filePath = `${dirPath}/${safeName}.zip`
      await exportThemeToFile(themeId, filePath)
      toast(t('theme_export_success'))
    } catch (err: any) {
      toast(t('theme_export_failed', { msg: err.message }))
    }
  }, [themeInfo.userThemes, t])

  // 删除主题 — 瞬间移除，切换到默认主题
  const handleDeleteTheme = useCallback(async () => {
    console.log('[Theme Remove] 删除按钮点击, activeUserTheme =', activeUserTheme?.id)
    if (!activeUserTheme) {
      toast(t('theme_edit_modal__select_user_theme') || '请先选择一个自定义主题')
      return
    }
    const themeId = activeUserTheme.id
    // 如果当前正在使用该主题，切换回默认
    if (settingState.setting['theme.id'] === themeId) {
      setTheme('green')
    }
    console.log('[Theme Remove] 即将调用 removeTheme, themeId =', themeId)
    await removeTheme(themeId)
    console.log('[Theme Remove] removeTheme 已返回')
    refreshThemes()
    toast(t('theme_edit_modal__remove_success'))
  }, [activeUserTheme, t, refreshThemes])

  // 导入主题
  const handleImportTheme = useCallback(() => {
    fileSelectRef.current?.show(
      {
        title: t('theme_import'),
        dirOnly: false,
        filter: ['zip', 'json'],
      },
      async (path: string) => {
        try {
          await importThemeFromFile(path)
          refreshThemes()
          toast(t('theme_import_success'))
        } catch (err: any) {
          toast(t('theme_import_failed', { msg: err.message }))
        }
      }
    )
  }, [t, refreshThemes])

  return (
    <SubTitle title={t('setting_basic_theme')}>
      <View style={styles.list}>
        {themeInfo.themes.map(({ id, config, darkConfig }) => {
          // 缩略图优先级：亮色竖屏 → 亮色横屏 → 暗色竖屏 → 暗色横屏
          const bgImageKey =
            config.extInfo['bg-image'] ||
            config.extInfo['bg-image-landscape'] ||
            (darkConfig?.extInfo['bg-image'] as string | undefined) ||
            (darkConfig?.extInfo['bg-image-landscape'] as string | undefined)
          const presetImage = bgImageKey ? BG_IMAGES[bgImageKey as keyof typeof BG_IMAGES] : undefined
          return (
            <ThemeItem
              key={id}
              color={config.themeColors['c-theme']}
              image={presetImage}
              showAll={showAll}
              id={id}
              name={t(`theme_${id}` as any)}
              setTheme={setThemeId}
            />
          )
        })}
        {themeInfo.userThemes.map(({ id, name, config, darkConfig }) => {
          // 缩略图优先级：亮色竖屏 → 亮色横屏 → 暗色竖屏 → 暗色横屏
          const bgImage =
            config.extInfo['bg-image'] ||
            config.extInfo['bg-image-landscape'] ||
            (darkConfig?.extInfo['bg-image'] as string | undefined) ||
            (darkConfig?.extInfo['bg-image-landscape'] as string | undefined)
          let image: ImageSourcePropType | undefined
          if (bgImage && bgImage !== 'none') {
            // bg-image 已是完整 URI（新格式）；兼容旧数据纯文件名
            let uri = bgImage
            if (!bgImage.startsWith('http') && !bgImage.startsWith('file://')) {
              uri = `file://${privateStorageDirectoryPath}/theme_images/${bgImage}`
            }
            image = { uri, headers: defaultHeaders }
          }
          return (
            <ThemeItem
              key={id}
              color={config.themeColors['c-theme']}
              image={image}
              showAll={showAll}
              id={id}
              name={name}
              setTheme={setThemeId}
            />
          )
        })}
        {showAll ? <AddThemeItem onPress={handleAddTheme} /> : null}
        <MoreBtn showAll={showAll} setShowAll={setShowAll} />
      </View>
      {showAll ? (
        <View style={styles.actionRow}>
          <ActionBtn
            label={t('theme_import')}
            onPress={handleImportTheme}
          />
          <ActionBtn
            label={t('theme_export')}
            onPress={handleExportTheme}
          />
          <ActionBtn
            label={t('theme_edit')}
            onPress={handleEditTheme}
          />
          <ActionBtn
            label={t('theme_delete')}
            onPress={handleDeleteTheme}
          />
        </View>
      ) : null}
      <FileSelect ref={fileSelectRef} />
      {showAll ? (
        <ChoosePath ref={choosePathRef} onConfirm={(path) => void handleExportConfirm(path)} />
      ) : null}
    </SubTitle>
  )
})

const ITEM_HEIGHT = 62
const COLOR_ITEM_HEIGHT = 36
const IMAGE_HEIGHT = 29
const styles = createStyle({
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 5,
  },
  item: {
    alignItems: 'center',
  },
  colorContent: {
    height: COLOR_ITEM_HEIGHT,
    borderRadius: 4,
    borderWidth: 1.6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageContent: {
    height: IMAGE_HEIGHT,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: {
    marginTop: 2,
  },
  moreBtn: {
    marginLeft: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    gap: scaleSizeW(10),
    marginTop: scaleSizeH(10),
    paddingLeft: scaleSizeW(5),
  },
  actionBtn: {
    flex: 1,
  },
  actionBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scaleSizeW(6),
    paddingVertical: scaleSizeH(8),
    paddingHorizontal: scaleSizeW(12),
    borderRadius: 4,
  },
})
