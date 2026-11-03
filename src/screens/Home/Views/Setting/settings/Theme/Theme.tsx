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
  const isActive = useMemo(() => activeThemeId == id, [activeThemeId, id])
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
  /** 由外层按「当前屏宽 / 每行列数」算好；不传则退回固定宽度 */
  itemWidth?: number
}) => {
  const theme = useTheme()
  const isActive = useActive(id)
  // 2026-11-03：「更多主题」已删除 —— 所有主题常显，不再有任何过滤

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
            onLoad={() => console.log('[Theme] Thumbnail loaded:', JSON.stringify(image))}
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

/*
  2026-11-03：「更多主题 / 收起」按钮（`MoreBtn`）已整体删除 ——
  用户要求主题直接平铺，不再有展开收起。
*/

/**
 * 导入 / 导出 / 编辑 / 删除主题 —— 视觉与「新建歌单」那颗胶囊按钮**完全同款**
 * （2026-11-03 用户要求）：`useSurface()` 面 + hairline 描边 + 全圆角 999 +
 * 主色图标与文字，不再是原来那个 `c-button-background` 的方块。
 */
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
  /*
    2026-11-03 用户：「把『更多主题』的展开和收起也删除，直接平铺」。
    原来的 `showAll` 状态 + `MoreBtn` 已去掉：主题**全部常显**，不再有「显示更多/收起」。
  */
  /** 主题列表容器的实测宽度：用来算「一行几列 / 每格多宽」 */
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
    console.log('[Theme Remove] 删除按钮点击, activeUserTheme =', activeUserTheme?.id)
    if (!activeUserTheme) {
      toast(t('theme_edit_modal__select_user_theme') || '请先选择一个自定义主题')
      return
    }
    const themeId = activeUserTheme.id
    if (settingState.setting['theme.id'] === themeId) {
      setTheme('green')
    }
    console.log('[Theme Remove] 即将调用 removeTheme, themeId =', themeId)
    await removeTheme(themeId)
    console.log('[Theme Remove] removeTheme 已返回')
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

  /*
    「一行显示多少个主题」= 按**当前屏宽**自动分配（2026-11-03 用户要求）。
    每个主题格最小约 `THEME_MIN_ITEM`，剩余空间平均分给各列 ——
    横屏 / 平板自动多列，小屏自动少列，不再靠固定 62dp 硬换行留出参差不齐的右边缘。
  */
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
        {themeInfo.userThemes.map(({ id, name, config, darkConfig }) => {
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
    // 放不下就换行（4 颗胶囊），不再硬塞一行导致文字被压
    flexWrap: 'wrap',
    gap: scaleSizeW(8),
    marginTop: scaleSizeH(10),
    paddingLeft: scaleSizeW(5),
  },
  actionBtn: {
    // 宽度由内容决定（同「新建歌单」那颗胶囊）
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
