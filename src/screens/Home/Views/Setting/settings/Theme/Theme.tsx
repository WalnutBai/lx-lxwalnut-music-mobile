import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  StyleSheet,
  View,
  TouchableOpacity,
  type ImageSourcePropType,
  type LayoutChangeEvent,
} from 'react-native'
import { Navigation } from 'react-native-navigation'
import { setTheme } from '@/core/theme'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useSurface, useTheme } from '@/store/theme/hook'

import SubTitle from '../../components/SubTitle'
import {
  BG_IMAGES,
  getAllThemes,
  type LocalTheme,
  importThemeFromFile,
  exportThemeToFile,
  removeTheme,
} from '@/theme/themes'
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
  /*
    编辑过的预设主题，实际生效的是它的隐藏覆盖副本（`user_theme_<预设id>`）。
    列表里只显示预设那一格，所以这里把副本也算作“这个预设被选中”。
  */
  const isActive = useMemo(
    () => activeThemeId == id || activeThemeId === 'user_theme_' + id,
    [activeThemeId, id]
  )
  return isActive
}

const ThemeItem = ({
  id,
  name,
  color,
  image,
  setTheme,
  itemWidth,
}: {
  id: string
  name: string
  color: string
  image?: ImageSourcePropType
  setTheme: (id: string) => void
  
  itemWidth?: number
}) => {
  const theme = useTheme()
  const isActive = useActive(id)

  return (
    <TouchableOpacity
      style={{ ...styles.item, width: itemWidth ?? scaleSizeH(ITEM_HEIGHT) }}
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
            onError={(e) =>
              console.error('[Theme] Thumbnail error:', e.nativeEvent, JSON.stringify(image))
            }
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
  )
}

const AddThemeItem = ({ onPress, itemWidth }: { onPress: () => void; itemWidth?: number }) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={{ ...styles.item, width: itemWidth ?? scaleSizeH(ITEM_HEIGHT) }}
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
          <Text
            size={19}
            color={theme['c-primary-font']}
            style={{ includeFontPadding: false, lineHeight: scaleSizeH(IMAGE_HEIGHT) }}
          >
            {'+'}
          </Text>
        </View>
      </View>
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
  const surface = useSurface()
  return (
    <TouchableOpacity style={styles.actionBtn} activeOpacity={0.7} onPress={onPress}>
      <View
        style={[
          styles.actionBtnInner,
          {
            backgroundColor: surface.surface,
            borderColor: surface.border,
            borderWidth: StyleSheet.hairlineWidth,
          },
        ]}
      >
        {icon ? <Icon name={icon} size={15} color={theme['c-primary']} /> : null}
        <Text size={12} color={theme['c-primary']} numberOfLines={1} style={styles.actionBtnText}>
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
  
  const [listWidth, setListWidth] = useState(0)
  const t = useI18n()
  const [themeInfo, setThemeInfo] = useState(initInfo)
  const fileSelectRef = useRef<FileSelectType>(null)
  const choosePathRef = useRef<ChoosePathType>(null)
  const exportThemeIdRef = useRef<string>('')
  const activeThemeId = useSettingValue('theme.id')

  const activeUserTheme = useMemo(
    () => themeInfo.userThemes.find((t) => t.id === activeThemeId),
    [themeInfo.userThemes, activeThemeId]
  )

  /*
    2026-11-07 用户：「编辑自带主题后，它自动多出一个自定义主题」。
    编辑预设时我们建的是一份**隐藏的覆盖副本**（id = `user_theme_<预设id>`）。
    列表里不该出现第二项，所以：
      · 选中预设时，如果它已有覆盖副本，实际切到副本（用户看不到差别）；
      · 副本本身在列表里被过滤掉（见下面的渲染）。
  */
  const setThemeId = useCallback(
    (id: string) => {
      const overrideId = 'user_theme_' + id
      const target = themeInfo.userThemes.some((t) => t.id === overrideId) ? overrideId : id
      requestAnimationFrame(() => {
        setTheme(target)
      })
    },
    [themeInfo.userThemes]
  )

  /** 预设的覆盖副本：不在列表里单独显示 */
  const visibleUserThemes = useMemo(() => {
    const presetIds = new Set(themeInfo.themes.map((t) => t.id))
    return themeInfo.userThemes.filter((t) => {
      const base = t.id.startsWith('user_theme_') ? t.id.slice('user_theme_'.length) : ''
      return !(base && presetIds.has(base))
    })
  }, [themeInfo.userThemes, themeInfo.themes])

  const refreshThemes = useCallback(() => {
    void getAllThemes().then(setThemeInfo)
  }, [])

  useEffect(() => {
    refreshThemes()
  }, [refreshThemes])

  useEffect(() => {
    const subscription = Navigation.events().registerComponentDidAppearListener(
      ({ componentId: appearedId }) => {
        const homeId = commonState.componentIds.find((c) => c.name === 'home')?.id
        if (appearedId === homeId) {
          refreshThemes()
        }
      }
    )
    return () => subscription.remove()
  }, [refreshThemes])

  const handleAddTheme = useCallback(() => {
    if (visibleUserThemes.length >= 10) {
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
  }, [visibleUserThemes.length, t])

  const handleEditTheme = useCallback(() => {
    /*
      2026-11-07 用户要求：**默认自带主题也能编辑**（进去只让改图 + 模糊度/透明度）。
      所以不再要求“当前选中的必须是自定义主题”：
        · 自定义主题 → 直接编辑它自己；
        · 预设主题   → 传它的 id，编辑器会建/复用一份固定覆盖副本。
    */
    /*
      ⚠️ 2026-11-10：如果当前生效的是「预设主题的覆盖副本」（id = `user_theme_<预设id>`），
      要把**预设 id** 传进编辑器，否则编辑器会把它当成普通自定义主题（进入全功能编辑）。
    */
    const activeId = activeUserTheme?.id ?? activeThemeId
    const overrideBase =
      activeId && activeId.startsWith('user_theme_') ? activeId.slice('user_theme_'.length) : ''
    const targetId =
      overrideBase && themeInfo.themes.some((t) => t.id === overrideBase) ? overrideBase : activeId
    if (!targetId) {
      toast(t('theme_edit_modal__select_user_theme'))
      return
    }
    const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (componentId) {
      navigations.pushThemeEditorScreen(componentId, targetId)
    }
  }, [activeUserTheme, activeThemeId, t])

  const handleExportTheme = useCallback(() => {
    if (!activeUserTheme) {
      toast(t('theme_edit_modal__select_user_theme'))
      return
    }
    exportThemeIdRef.current = activeUserTheme.id
    choosePathRef.current?.show({
      title: t('theme_export_select_dir'),
      dirOnly: true,
    })
  }, [activeUserTheme, t])

  const handleExportConfirm = useCallback(
    async (dirPath: string) => {
      const themeId = exportThemeIdRef.current
      if (!themeId) return
      const theme = themeInfo.userThemes.find((t) => t.id === themeId)
      if (!theme) return
      try {
        const safeName = theme.name.replace(/[\/\\:*?"<>|]/g, '_') || 'theme'
        const filePath = `${dirPath}/${safeName}.zip`
        await exportThemeToFile(themeId, filePath)
        toast(t('theme_export_success'))
      } catch (err: any) {
        toast(t('theme_export_failed', { msg: err.message }))
      }
    },
    [themeInfo.userThemes, t]
  )

  const handleDeleteTheme = useCallback(async () => {
    if (!activeUserTheme) {
      toast(t('theme_edit_modal__select_user_theme'))
      return
    }
    const themeId = activeUserTheme.id
    if (settingState.setting['theme.id'] === themeId) {
      setTheme('green')
    }
    await removeTheme(themeId)
    refreshThemes()
    toast(t('theme_edit_modal__remove_success'))
  }, [activeUserTheme, t, refreshThemes])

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

  const THEME_GAP = 10
  const THEME_MIN_ITEM = scaleSizeH(66)
  const themeColumns = useMemo(() => {
    if (listWidth <= 0) return 0
    return Math.max(3, Math.floor((listWidth + THEME_GAP) / (THEME_MIN_ITEM + THEME_GAP)))
  }, [listWidth])
  const themeItemWidth = useMemo(() => {
    if (listWidth <= 0 || themeColumns <= 0) return undefined
    return Math.floor((listWidth - THEME_GAP * (themeColumns - 1)) / themeColumns)
  }, [listWidth, themeColumns])

  const handleListLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width)
    setListWidth((prev) => (Math.abs(prev - w) > 1 ? w : prev))
  }, [])

  return (
    <SubTitle title={t('setting_basic_theme')}>
      <View style={styles.list} onLayout={handleListLayout}>
        {themeInfo.themes.map(({ id, config, darkConfig }) => {
          const bgImageKey =
            config.extInfo['bg-image'] ||
            config.extInfo['bg-image-landscape'] ||
            (darkConfig?.extInfo['bg-image'] as string | undefined) ||
            (darkConfig?.extInfo['bg-image-landscape'] as string | undefined)
          const presetImage = bgImageKey
            ? BG_IMAGES[bgImageKey as keyof typeof BG_IMAGES]
            : undefined
          return (
            <ThemeItem
              key={id}
              color={config.themeColors['c-theme']}
              image={presetImage}
              id={id}
              name={t(`theme_${id}` as any)}
              setTheme={setThemeId}
              itemWidth={themeItemWidth}
            />
          )
        })}
        {visibleUserThemes.map(({ id, name, config, darkConfig }) => {
          const bgImage =
            config.extInfo['bg-image'] ||
            config.extInfo['bg-image-landscape'] ||
            (darkConfig?.extInfo['bg-image'] as string | undefined) ||
            (darkConfig?.extInfo['bg-image-landscape'] as string | undefined)
          let image: ImageSourcePropType | undefined
          if (bgImage && bgImage !== 'none') {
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
              id={id}
              name={name}
              setTheme={setThemeId}
              itemWidth={themeItemWidth}
            />
          )
        })}
        <AddThemeItem onPress={handleAddTheme} itemWidth={themeItemWidth} />
      </View>
      <View style={styles.actionRow}>
        <ActionBtn label={t('theme_import')} onPress={handleImportTheme} />
        <ActionBtn label={t('theme_export')} onPress={handleExportTheme} />
        <ActionBtn label={t('theme_edit')} onPress={handleEditTheme} />
        <ActionBtn label={t('theme_delete')} onPress={handleDeleteTheme} />
      </View>
      <FileSelect ref={fileSelectRef} />
      <ChoosePath ref={choosePathRef} onConfirm={(path) => void handleExportConfirm(path)} />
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
    
    flexWrap: 'wrap',
    gap: scaleSizeW(8),
    marginTop: scaleSizeH(10),
    paddingLeft: scaleSizeW(5),
  },
  actionBtn: {
    
  },
  actionBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  actionBtnText: {
    marginLeft: 4,
  },
})
