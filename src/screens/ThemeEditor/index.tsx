import { memo, useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { View, ScrollView, TouchableOpacity, TextInput, Image } from 'react-native'

import { useI18n } from '@/lang'
import { useStatusbarHeight } from '@/store/common/hook'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { createStyle, toast } from '@/utils/tools'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import { pop } from '@/navigation'
import { showColorPickerModal } from '@/navigation/utils'
import { getAllThemes, saveTheme, getTheme } from '@/theme/themes'
import { createThemeColors } from '@/theme/themes/utils'
import defaultThemes from '@/theme/themes/themes'
import { applyTheme } from '@/core/theme'
import themeState from '@/store/theme/state'
import { privateStorageDirectoryPath, mkdir, copyFile, unlink } from '@/utils/fs'
import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import SwipeBackView from '@/components/common/SwipeBackView'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { copyFontToTheme, removeThemeFont, THEME_FONT_DIR } from '@/core/theme/font'

const THEME_BG_DIR = privateStorageDirectoryPath + '/theme_images'

// 背景图方向：竖屏(portrait) / 横屏(landscape)
type BgOrient = 'portrait' | 'landscape'
const BG_FIELD: Record<BgOrient, 'bg-image' | 'bg-image-landscape'> = {
  portrait: 'bg-image',
  landscape: 'bg-image-landscape',
}
// 将 extInfo 中的 bg-image 值统一转为完整 URI（兼容旧文件名格式）
const toFullUri = (val: string | undefined): string => {
  if (!val || val === 'none') return ''
  if (val.startsWith('http') || val.startsWith('file://')) return val
  return `file://${THEME_BG_DIR}/${val}`
}

interface ColorItemConfig {
  key: string
  labelKey: string
  group: 'base' | 'badge'
}

const COLOR_ITEMS: ColorItemConfig[] = [
  { key: 'primary', labelKey: 'theme_edit_modal__primary', group: 'base' },
  { key: 'font', labelKey: 'theme_edit_modal__font', group: 'base' },
  { key: 'appBg', labelKey: 'theme_edit_modal__app_bg', group: 'base' },
  { key: 'mainBg', labelKey: 'theme_edit_modal__main_bg', group: 'base' },
  { key: 'badgePrimary', labelKey: 'theme_edit_modal__badge_primary', group: 'badge' },
  { key: 'badgeSecondary', labelKey: 'theme_edit_modal__badge_secondary', group: 'badge' },
]

const resolveColor = (color: string, theme: LX.Theme): string => {
  if (!color) return '#ffffff'
  const varRxp = /^var\((.+)\)$/
  const match = color.match(varRxp)
  if (match) {
    const key = match[1] as keyof LX.ThemeColors
    return theme.config.themeColors[key] || '#ffffff'
  }
  return color
}

// 将 rgb/rgba/hex 颜色统一转为 #rrggbb / #rrggbbaa 格式
const rgbToHex = (color: string): string => {
  if (!color) return '#ffffff'
  if (color.startsWith('#')) return color
  const match = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (!match) return color
  const r = parseInt(match[1]).toString(16).padStart(2, '0')
  const g = parseInt(match[2]).toString(16).padStart(2, '0')
  const b = parseInt(match[3]).toString(16).padStart(2, '0')
  const aMatch = color.match(/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)/)
  if (aMatch) {
    const a = Math.round(parseFloat(aMatch[1]) * 255)
      .toString(16)
      .padStart(2, '0')
    return `#${r}${g}${b}${a}`
  }
  return `#${r}${g}${b}`
}

// 获取默认主题（green）的对应颜色，用于重置功能
const getDefaultColor = (itemKey: string): string => {
  const green = defaultThemes[0] as unknown as LX.Theme
  if (itemKey === 'primary') return rgbToHex(green.config.themeColors['c-primary'])
  if (itemKey === 'font') return rgbToHex(green.config.themeColors['c-1000'])
  if (itemKey === 'appBg')
    return rgbToHex(resolveColor(green.config.extInfo['c-app-background'], green))
  if (itemKey === 'mainBg')
    return rgbToHex(resolveColor(green.config.extInfo['c-main-background'], green))
  if (itemKey === 'badgePrimary')
    return rgbToHex(resolveColor(green.config.extInfo['c-badge-primary'], green))
  if (itemKey === 'badgeSecondary') return rgbToHex(green.config.extInfo['c-badge-secondary'])
  return '#ffffff'
}

// 新建主题：同时创建亮色（green 模板）和暗色（black 模板）配置
const createNewTheme = (): LX.Theme => {
  const sources = defaultThemes as unknown as LX.Theme[]
  const greenSource = sources.find((t) => t.id === 'green')
  const blackSource = sources.find((t) => t.id === 'black')

  // 亮色配置：从 green 模板复制，回退到内建默认值
  const lightConfig = greenSource
    ? {
        themeColors: { ...greenSource.config.themeColors },
        extInfo: { ...greenSource.config.extInfo },
      }
    : {
        themeColors: createThemeColors('#4daf7c', '#212121', false),
        extInfo: {
          'c-app-background': 'var(c-primary-light-600-alpha-700)',
          'c-main-background': '#ffffff',
          'bg-image': '',
          'bg-image-landscape': '',
          'bg-image-position': 'center',
          'bg-image-size': 'cover',
          'c-badge-primary': 'var(c-primary)',
          'c-badge-secondary': '#4baed5',
          'c-liked': '#ef4444',
        },
      }
  // 清空背景图引用（新建主题不应继承预设主题的内置背景图资源）
  lightConfig.extInfo['bg-image'] = ''
  lightConfig.extInfo['bg-image-landscape'] = ''

  // 暗色配置：从 black 模板复制，回退到内建默认值
  const darkConfig = blackSource
    ? {
        themeColors: { ...blackSource.config.themeColors },
        extInfo: { ...blackSource.config.extInfo },
      }
    : {
        themeColors: createThemeColors('#3c9966', '#f0f0f0', true),
        extInfo: {
          'c-app-background': 'rgba(0, 0, 0, 0)',
          'c-main-background': 'rgba(19, 19, 19, 0.95)',
          'bg-image': '',
          'bg-image-landscape': '',
          'bg-image-position': 'center',
          'bg-image-size': 'cover',
          'c-badge-primary': 'var(c-primary-dark-200)',
          'c-badge-secondary': 'var(c-primary)',
          'c-liked': '#ef4444',
        },
      }
  darkConfig.extInfo['bg-image'] = ''
  darkConfig.extInfo['bg-image-landscape'] = ''
  // 暗色蒙版默认开启：暗色主题叠加半透明暗色蒙版（背景图变暗），关闭则背景图直出
  darkConfig.extInfo['enable-dark-mask'] = 'false'

  return {
    id: 'user_theme_' + Date.now(),
    name: '',
    isDark: false,
    isCustom: true,
    config: lightConfig,
    darkConfig,
  }
}

const copyTheme = (theme: LX.Theme): LX.Theme => {
  const result: LX.Theme = {
    ...theme,
    config: {
      ...theme.config,
      extInfo: { ...theme.config.extInfo },
      themeColors: { ...theme.config.themeColors },
    },
  }
  if (theme.darkConfig) {
    result.darkConfig = {
      ...theme.darkConfig,
      extInfo: { ...theme.darkConfig.extInfo },
      themeColors: { ...theme.darkConfig.themeColors },
    }
  }
  return result
}

interface ThemeEditorProps {
  componentId: string
  themeId?: string
}

const ThemeEditor = memo(({ componentId, themeId }: ThemeEditorProps) => {
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const [editingTheme, setEditingTheme] = useState<LX.Theme | null>(null)
  const [themeName, setThemeName] = useState('')
  // 当前编辑模式：亮色 / 暗色
  const [editMode, setEditMode] = useState<'light' | 'dark'>('light')
  // 图片状态改为双模式格式（light + dark 各自维护竖屏/横屏）
  const [originBgs, setOriginBgs] = useState<{
    light: { portrait: string; landscape: string }
    dark: { portrait: string; landscape: string }
  }>({
    light: { portrait: '', landscape: '' },
    dark: { portrait: '', landscape: '' },
  })
  const [tempPaths, setTempPaths] = useState<{
    light: { portrait: string; landscape: string }
    dark: { portrait: string; landscape: string }
  }>({
    light: { portrait: '', landscape: '' },
    dark: { portrait: '', landscape: '' },
  })
  const [previewUris, setPreviewUris] = useState<{
    light: { portrait: string; landscape: string }
    dark: { portrait: string; landscape: string }
  }>({
    light: { portrait: '', landscape: '' },
    dark: { portrait: '', landscape: '' },
  })
  const [showTemplatePicker, setShowTemplatePicker] = useState(false)
  const fileSelectRef = useRef<FileSelectType>(null)
  const originalThemeRef = useRef<LX.Theme | null>(null)
  // 用 ref 存储最新状态，避免 FileSelect 回调闭包过期
  const editingThemeRef = useRef<LX.Theme | null>(null)
  const tempPathsRef = useRef<{
    light: { portrait: string; landscape: string }
    dark: { portrait: string; landscape: string }
  }>({
    light: { portrait: '', landscape: '' },
    dark: { portrait: '', landscape: '' },
  })
  useEffect(() => {
    editingThemeRef.current = editingTheme
  }, [editingTheme])
  useEffect(() => {
    tempPathsRef.current = tempPaths
  }, [tempPaths])
  // 长按删除时标记，避免松手后 onPress 误触发文件选择器
  const longPressedRef = useRef(false)

  // 获取当前编辑模式的配置
  const getActiveConfig = useCallback(
    (theme: LX.Theme): LX.Theme['config'] => {
      return editMode === 'light' ? theme.config : theme.darkConfig || theme.config
    },
    [editMode]
  )

  // 构造一个使用当前模式 config 的临时 theme，供 resolveColor 解析 var() 颜色
  const activeThemeForColor = useCallback(
    (theme: LX.Theme): LX.Theme => {
      if (editMode === 'dark' && theme.darkConfig) {
        return { ...theme, config: theme.darkConfig, isDark: true }
      }
      return theme
    },
    [editMode]
  )

  useEffect(() => {
    setComponentId(COMPONENT_IDS.THEME_EDITOR, componentId)
    void getAllThemes().then(({ themes, userThemes }) => {
      let targetTheme: LX.Theme | null = null
      if (themeId) {
        // 先从自定义主题查找，找不到再从预设主题查找
        targetTheme = userThemes.find((t) => t.id === themeId) || null
        if (!targetTheme) {
          const preset = themes.find((t) => t.id === themeId)
          if (preset) {
            // 找到预设主题，复制一份作为编辑基础（生成新 ID，标记为自定义）
            targetTheme = copyTheme(preset)
            targetTheme.id = 'user_theme_' + Date.now()
            targetTheme.name = ''
            targetTheme.isCustom = true
          }
        }
      }
      if (!targetTheme) {
        targetTheme = createNewTheme()
      } else {
        targetTheme = copyTheme(targetTheme)
        originalThemeRef.current = targetTheme
        const pUri = toFullUri(targetTheme.config.extInfo['bg-image'])
        const lUri = toFullUri(targetTheme.config.extInfo['bg-image-landscape'])
        // 同步到 extInfo，确保保存时 origin/current 格式一致，避免误删图片文件
        targetTheme.config.extInfo['bg-image'] = pUri
        targetTheme.config.extInfo['bg-image-landscape'] = lUri
        setOriginBgs((prev) => ({ ...prev, light: { portrait: pUri, landscape: lUri } }))
        setPreviewUris((prev) => ({ ...prev, light: { portrait: pUri, landscape: lUri } }))

        // 处理暗色变体的背景图
        if (targetTheme.darkConfig) {
          const dPUri = toFullUri(targetTheme.darkConfig.extInfo['bg-image'])
          const dLUri = toFullUri(targetTheme.darkConfig.extInfo['bg-image-landscape'])
          targetTheme.darkConfig.extInfo['bg-image'] = dPUri
          targetTheme.darkConfig.extInfo['bg-image-landscape'] = dLUri
          setOriginBgs((prev) => ({ ...prev, dark: { portrait: dPUri, landscape: dLUri } }))
          setPreviewUris((prev) => ({ ...prev, dark: { portrait: dPUri, landscape: dLUri } }))
        }
      }
      setEditingTheme(targetTheme)
      setThemeName(targetTheme.name)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const applyPrimaryColor = useCallback(
    (color: string, fontColor: string, dark: boolean) => {
      setEditingTheme((prev) => {
        if (!prev) return prev
        const newTheme = copyTheme(prev)
        const target =
          editMode === 'light' ? newTheme.config : newTheme.darkConfig || newTheme.config
        target.themeColors = createThemeColors(color, fontColor, dark)
        return newTheme
      })
    },
    [editMode]
  )

  const handleColorEdit = useCallback(
    async (itemKey: string) => {
      if (!editingTheme) return
      const activeConfig = getActiveConfig(editingTheme)
      let currentColor = '#ffffff'
      let title = t(itemKey as any) || '颜色'

      if (itemKey === 'primary') {
        currentColor = rgbToHex(activeConfig.themeColors['c-primary'])
        title = t('theme_edit_modal__primary')
      } else if (itemKey === 'font') {
        currentColor = rgbToHex(activeConfig.themeColors['c-1000'])
        title = t('theme_edit_modal__font')
      } else if (itemKey === 'appBg') {
        currentColor = rgbToHex(
          resolveColor(activeConfig.extInfo['c-app-background'], activeThemeForColor(editingTheme))
        )
        title = t('theme_edit_modal__app_bg')
      } else if (itemKey === 'mainBg') {
        currentColor = rgbToHex(
          resolveColor(activeConfig.extInfo['c-main-background'], activeThemeForColor(editingTheme))
        )
        title = t('theme_edit_modal__main_bg')
      } else if (itemKey === 'badgePrimary') {
        currentColor = rgbToHex(
          resolveColor(activeConfig.extInfo['c-badge-primary'], activeThemeForColor(editingTheme))
        )
        title = t('theme_edit_modal__badge_primary')
      } else if (itemKey === 'badgeSecondary') {
        currentColor = rgbToHex(activeConfig.extInfo['c-badge-secondary'])
        title = t('theme_edit_modal__badge_secondary')
      }

      const newColor = await showColorPickerModal(currentColor, title, getDefaultColor(itemKey))
      if (!newColor) return

      setEditingTheme((prev) => {
        if (!prev) return prev
        const newTheme = copyTheme(prev)
        const target =
          editMode === 'light' ? newTheme.config : newTheme.darkConfig || newTheme.config

        if (itemKey === 'primary') {
          target.themeColors = createThemeColors(
            newColor,
            target.themeColors['c-1000'],
            editMode === 'dark'
          )
        } else if (itemKey === 'font') {
          target.themeColors = createThemeColors(
            target.themeColors['c-primary'],
            newColor,
            editMode === 'dark'
          )
        } else if (itemKey === 'appBg') {
          target.extInfo['c-app-background'] = newColor
        } else if (itemKey === 'mainBg') {
          target.extInfo['c-main-background'] = newColor
        } else if (itemKey === 'badgePrimary') {
          target.extInfo['c-badge-primary'] = newColor
        } else if (itemKey === 'badgeSecondary') {
          target.extInfo['c-badge-secondary'] = newColor
        }

        return newTheme
      })
    },
    [editingTheme, t, editMode, getActiveConfig, activeThemeForColor]
  )

  const getColorDisplay = useCallback(
    (itemKey: string): string => {
      if (!editingTheme) return '#ffffff'
      const activeConfig = getActiveConfig(editingTheme)
      const colorTheme = activeThemeForColor(editingTheme)
      if (itemKey === 'primary') return rgbToHex(activeConfig.themeColors['c-primary'])
      if (itemKey === 'font') return rgbToHex(activeConfig.themeColors['c-1000'])
      if (itemKey === 'appBg')
        return rgbToHex(resolveColor(activeConfig.extInfo['c-app-background'], colorTheme))
      if (itemKey === 'mainBg')
        return rgbToHex(resolveColor(activeConfig.extInfo['c-main-background'], colorTheme))
      if (itemKey === 'badgePrimary')
        return rgbToHex(resolveColor(activeConfig.extInfo['c-badge-primary'], colorTheme))
      if (itemKey === 'badgeSecondary') return rgbToHex(activeConfig.extInfo['c-badge-secondary'])
      return '#ffffff'
    },
    [editingTheme, getActiveConfig, activeThemeForColor]
  )

  // 暗色蒙版开关状态（仅暗色模式有意义，默认关闭）
  const darkMaskOn = useMemo(() => {
    if (editMode !== 'dark' || !editingTheme?.darkConfig) return false
    return editingTheme.darkConfig.extInfo['enable-dark-mask'] === 'true'
  }, [editingTheme, editMode])

  const handleToggleDarkMask = useCallback(() => {
    setEditingTheme((prev) => {
      if (!prev || !prev.darkConfig) return prev
      const newTheme = copyTheme(prev)
      const target = newTheme.darkConfig
      target.extInfo['enable-dark-mask'] =
        target.extInfo['enable-dark-mask'] === 'true' ? 'false' : 'true'
      return newTheme
    })
  }, [])

  // 加载预设模板作为编辑主题的基础
  // 用户可以查看所有预设主题的默认参数，但预设本身不可修改
  const handleLoadTemplate = useCallback(
    (templateId: string) => {
      const source = (defaultThemes as unknown as LX.Theme[]).find((t) => t.id === templateId)
      if (!source) return

      const current = editingThemeRef.current
      setEditingTheme((prev) => {
        if (!prev) return prev
        const newTheme = copyTheme(prev)
        newTheme.id = current?.id || 'user_theme_' + Date.now()
        newTheme.name = current?.name || ''
        newTheme.isCustom = true

        // 只替换6个颜色数值，保留用户已有的图片
        const target =
          editMode === 'light'
            ? newTheme.config
            : newTheme.darkConfig ||
              (newTheme.darkConfig = {
                themeColors: { ...prev.config.themeColors },
                extInfo: { ...prev.config.extInfo },
              })
        // 替换颜色配置
        target.themeColors = { ...source.config.themeColors }
        // 替换 extInfo 中的非图片字段
        target.extInfo['c-app-background'] = source.config.extInfo['c-app-background']
        target.extInfo['c-main-background'] = source.config.extInfo['c-main-background']
        target.extInfo['c-badge-primary'] = source.config.extInfo['c-badge-primary']
        target.extInfo['c-badge-secondary'] = source.config.extInfo['c-badge-secondary']
        target.extInfo['c-liked'] = source.config.extInfo['c-liked'] || target.extInfo['c-liked']
        // bg-image 和 bg-image-landscape 保持不变（保留用户图片）
        return newTheme
      })
      if (!current?.name) setThemeName('')
      setShowTemplatePicker(false)
    },
    [editMode]
  )

  const handleSelectBgImage = useCallback(
    (orient: BgOrient) => {
      fileSelectRef.current?.show(
        {
          title: t('theme_edit_modal__select_bg_file'),
          dirOnly: false,
          filter: ['jpg', 'jpeg', 'png', 'webp'],
        },
        async (path: string) => {
          // 用 ref 获取最新状态，避免闭包过期导致横屏替换竖屏
          const currentTheme = editingThemeRef.current
          if (!path || !currentTheme) return
          try {
            await mkdir(THEME_BG_DIR)
            const extension = path.split('.').pop()?.split('?')[0] || 'jpg'
            const fileName = `${currentTheme.id}_${orient}_${Date.now()}.${extension}`
            const newPath = `${THEME_BG_DIR}/${fileName}`
            await copyFile(path, newPath)
            const oldTempPath = tempPathsRef.current[editMode][orient]
            if (oldTempPath) {
              void unlink(oldTempPath).catch(() => {})
            }
            setTempPaths((prev) => ({
              ...prev,
              [editMode]: { ...prev[editMode], [orient]: newPath },
            }))
            const previewUri = `file://${newPath}`
            setPreviewUris((prev) => ({
              ...prev,
              [editMode]: { ...prev[editMode], [orient]: previewUri },
            }))
            setEditingTheme((prev) => {
              if (!prev) return prev
              const newTheme = copyTheme(prev)
              const target =
                editMode === 'light' ? newTheme.config : newTheme.darkConfig || newTheme.config
              // 与 CustomBg 一致：直接存完整 file:// URI，避免后续路径拼接出错
              target.extInfo[BG_FIELD[orient]] = previewUri
              return newTheme
            })
          } catch (error: any) {
            console.error('选择背景图片失败:', error instanceof Error ? error.message : error)
            toast(t('theme_edit_modal__bg_image_error') || `设置背景图片失败: ${error.message}`)
          }
        }
      )
    },
    [t, editMode]
  )

  const handleRemoveBgImage = useCallback(
    (orient: BgOrient) => {
      const oldTempPath = tempPathsRef.current[editMode][orient]
      if (oldTempPath) {
        void unlink(oldTempPath).catch(() => {})
        setTempPaths((prev) => ({ ...prev, [editMode]: { ...prev[editMode], [orient]: '' } }))
      }
      setPreviewUris((prev) => ({ ...prev, [editMode]: { ...prev[editMode], [orient]: '' } }))
      setEditingTheme((prev) => {
        if (!prev) return prev
        const newTheme = copyTheme(prev)
        const target =
          editMode === 'light' ? newTheme.config : newTheme.darkConfig || newTheme.config
        target.extInfo[BG_FIELD[orient]] = ''
        return newTheme
      })
    },
    [editMode]
  )

  // ===== 主题字体（主题属性，随主题导出/导入） =====

  // 选择字体文件并拷贝到主题专属目录，写入 extInfo（仅亮色 config，字体随主题整体）
  const handleSelectFont = useCallback(() => {
    const currentTheme = editingThemeRef.current
    if (!currentTheme) return
    fileSelectRef.current?.show(
      {
        title: t('theme_font_select'),
        dirOnly: false,
        filter: ['ttf', 'otf'],
      },
      async (path: string) => {
        if (!path) return
        try {
          const fontExtInfo = await copyFontToTheme(currentTheme.id, path)
          setEditingTheme((prev) => {
            if (!prev) return prev
            const newTheme = copyTheme(prev)
            newTheme.config.extInfo['font-family'] = fontExtInfo['font-family']
            newTheme.config.extInfo['font-name'] = fontExtInfo['font-name']
            return newTheme
          })
          toast(t('theme_font_import_success'))
        } catch (error: any) {
          toast(t('theme_font_import_failed', { msg: error.message }))
        }
      }
    )
  }, [t])

  // 移除主题字体：删除字体文件并清空 extInfo
  const handleRemoveFont = useCallback(async () => {
    const currentTheme = editingThemeRef.current
    if (!currentTheme) return
    try {
      await removeThemeFont(currentTheme.id)
    } catch {
      /* 文件删除失败不阻断，仍清空引用 */
    }
    setEditingTheme((prev) => {
      if (!prev) return prev
      const newTheme = copyTheme(prev)
      delete newTheme.config.extInfo['font-family']
      delete newTheme.config.extInfo['font-name']
      return newTheme
    })
    toast(t('theme_font_remove_success'))
  }, [t])

  const handleSave = useCallback(async () => {
    if (!editingTheme) return
    if (!themeName.trim()) {
      toast(t('theme_edit_modal__name_required'))
      return
    }
    const savedTheme = copyTheme(editingTheme)
    savedTheme.name = themeName.trim().substring(0, 20)
    await saveTheme(savedTheme)
    global.app_event.webdavSyncChanged('images')
    // 删除已更换/移除的旧背景图文件（亮色+暗色各自的竖屏+横屏）
    ;(['light', 'dark'] as const).forEach((mode) => {
      ;(['portrait', 'landscape'] as BgOrient[]).forEach((orient) => {
        const origin = originBgs[mode][orient]
        const config = mode === 'light' ? savedTheme.config : savedTheme.darkConfig
        if (!config) return
        const current = (config.extInfo[BG_FIELD[orient]] as string) || ''
        if (origin && current !== origin) {
          void unlink(origin.replace(/^file:\/\//, '')).catch(() => {})
        }
      })
    })
    toast(t('theme_edit_modal__save_success'))
    // 如果编辑的是当前正在使用的主题，保存后立即重新加载并应用
    if (themeId && themeId === themeState.theme.id) {
      void getTheme().then(applyTheme)
    }
    void pop(componentId)
  }, [editingTheme, themeName, originBgs, t, componentId, themeId])

  const handleSaveNew = useCallback(async () => {
    if (!editingTheme) return
    if (!themeName.trim()) {
      toast(t('theme_edit_modal__name_required'))
      return
    }
    const newTheme = copyTheme(editingTheme)
    newTheme.id = 'user_theme_' + Date.now()
    newTheme.name = themeName.trim().substring(0, 20)
    // 迁移全部 4 张图（亮色/暗色 × 竖屏/横屏）到新主题专属文件，
    // 避免新主题继续借用旧主题的图片文件（旧主题被删后引用会变成死链导致导出丢失）
    for (const mode of ['light', 'dark'] as const) {
      const target = mode === 'light' ? newTheme.config : newTheme.darkConfig || newTheme.config
      for (const orient of ['portrait', 'landscape'] as BgOrient[]) {
        const tmp = tempPaths[mode]?.[orient]
        const srcUri = tmp || (target.extInfo[BG_FIELD[orient]] as string) || ''
        if (!srcUri || srcUri.startsWith('http')) continue
        const srcPath = srcUri.startsWith('file://') ? srcUri.slice(7) : srcUri
        const extension = (srcUri.split('.').pop() || 'jpg').split('?')[0]
        const newFileName = `${newTheme.id}_${orient}_${Date.now()}.${extension}`
        const newPath = `${THEME_BG_DIR}/${newFileName}`
        try {
          await copyFile(srcPath, newPath)
          target.extInfo[BG_FIELD[orient]] = `file://${newPath}`
        } catch {
          // 源文件不存在（如旧主题图片已丢失）：清空引用，杜绝写入死链
          target.extInfo[BG_FIELD[orient]] = ''
        }
      }
    }
    // 迁移字体文件到新主题专属命名（避免新主题借用旧主题字体，旧主题删除后变死链）
    const fontRef = newTheme.config.extInfo['font-family']
    if (fontRef && fontRef.startsWith('file://')) {
      const srcFontPath = fontRef.slice(7)
      const fontExt = (srcFontPath.split('.').pop() || 'ttf').split('?')[0]
      const newFontPath = `${THEME_FONT_DIR}/${newTheme.id}_font.${fontExt}`
      try {
        await mkdir(THEME_FONT_DIR)
        await copyFile(srcFontPath, newFontPath)
        newTheme.config.extInfo['font-family'] = `file://${newFontPath}`
      } catch {
        // 源字体不存在：清空引用，避免死链
        delete newTheme.config.extInfo['font-family']
        delete newTheme.config.extInfo['font-name']
      }
    }
    await saveTheme(newTheme)
    global.app_event.webdavSyncChanged('images')
    toast(t('theme_edit_modal__save_success'))
    void pop(componentId)
  }, [editingTheme, themeName, tempPaths, editMode, t, componentId])

  const handleBack = useCallback(() => {
    // 丢弃未保存的临时图（亮色+暗色各自的竖屏+横屏）
    ;(['light', 'dark'] as const).forEach((mode) => {
      ;(['portrait', 'landscape'] as BgOrient[]).forEach((orient) => {
        if (tempPaths[mode][orient]) void unlink(tempPaths[mode][orient]).catch(() => {})
      })
    })
    void pop(componentId)
  }, [tempPaths, componentId])

  // 硬件返回键：与侧滑返回一致，触发 handleBack
  useBackHandler(() => {
    handleBack()
    return true
  })

  if (!editingTheme) {
    return (
      <View style={[styles.container, { backgroundColor: '#ffffff' }]}>
        <View style={{ height: statusBarHeight }} />
        <View style={styles.loadingContainer}>
          <Text color="#212121">Loading...</Text>
        </View>
      </View>
    )
  }

  const baseItems = COLOR_ITEMS.filter((item) => item.group === 'base')
  const badgeItems = COLOR_ITEMS.filter((item) => item.group === 'badge')

  return (
    <SwipeBackView onBack={handleBack} style={[{ backgroundColor: '#ffffff' }]}>
      <View style={{ height: statusBarHeight }} />
      {/* Header — 外壳固定亮色，不随编辑主题变化 */}
      <View style={[styles.header, { borderBottomColor: '#e0e0e0' }]}>
        <TouchableOpacity onPress={handleBack} style={styles.headerBtn}>
          <Icon name="chevron-left" size={20} color="#212121" />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: '#212121' }]} numberOfLines={1}>
          {themeId ? t('theme_edit_modal__title_edit') : t('theme_edit_modal__title_add')}
        </Text>
        {/* 亮色/暗色切换 */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity
            onPress={() => setEditMode('light')}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 4,
              backgroundColor: editMode === 'light' ? '#4daf7c' : 'transparent',
              marginRight: 4,
            }}
          >
            <Text size={13} color={editMode === 'light' ? '#fff' : '#212121'}>
              亮色
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setEditMode('dark')}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 4,
              backgroundColor: editMode === 'dark' ? '#333' : 'transparent',
            }}
          >
            <Text size={13} color={editMode === 'dark' ? '#fff' : '#212121'}>
              暗色
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={styles.scrollView} keyboardShouldPersistTaps="handled">
        {/* 预览区 — 使用 editingTheme 颜色实时预览 */}
        <View style={[styles.previewSection, { backgroundColor: getColorDisplay('mainBg') }]}>
          <View style={styles.previewRow}>
            {(['portrait', 'landscape'] as BgOrient[]).map((orient) => {
              const uri = previewUris[editMode][orient]
              return (
                <View key={orient} style={styles.previewCol}>
                  <Text style={[styles.previewLabel, { color: getColorDisplay('font') }]}>
                    {orient === 'portrait' ? '竖屏背景' : '横屏背景'}
                  </Text>
                  <TouchableOpacity
                    style={[
                      styles.previewBox,
                      {
                        backgroundColor: getColorDisplay('appBg'),
                        borderColor: getColorDisplay('primary'),
                      },
                    ]}
                    activeOpacity={0.7}
                    onPress={() => {
                      // 若刚触发过长按删除，本次 onPress（松手时）直接吞掉，不打开文件选择器
                      if (longPressedRef.current) {
                        longPressedRef.current = false
                        return
                      }
                      handleSelectBgImage(orient)
                    }}
                    onLongPress={
                      uri
                        ? () => {
                            longPressedRef.current = true
                            handleRemoveBgImage(orient)
                          }
                        : undefined
                    }
                  >
                    {uri ? (
                      <>
                        <Image source={{ uri }} style={styles.previewBgImage} resizeMode="cover" />
                        {editMode === 'dark' && darkMaskOn ? (
                          <View
                            style={{
                              position: 'absolute',
                              left: 0,
                              top: 0,
                              right: 0,
                              bottom: 0,
                              backgroundColor: getColorDisplay('mainBg'),
                            }}
                          />
                        ) : null}
                        <View style={styles.previewEditOverlay}>
                          <Text color="#fff" size={13} style={styles.previewEditText}>
                            {t('theme_edit_modal__bg_image_change')}
                          </Text>
                        </View>
                      </>
                    ) : (
                      <View style={styles.previewEmpty}>
                        <Text size={36} color={getColorDisplay('primary')}>
                          {'+'}
                        </Text>
                        <Text size={12} color={getColorDisplay('primary')} style={{ marginTop: 4 }}>
                          {t('theme_edit_modal__bg_image_change')}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                </View>
              )
            })}
          </View>

          {/* 徽章预览 */}
          <View style={styles.previewBadges}>
            <View style={[styles.themeBadge, { backgroundColor: getColorDisplay('badgePrimary') }]}>
              <Text style={styles.themeBadgeText} color="#fff">
                {'HQ'}
              </Text>
            </View>
            <View
              style={[styles.themeBadge, { backgroundColor: getColorDisplay('badgeSecondary') }]}
            >
              <Text style={styles.themeBadgeText} color="#fff">
                {'SQ'}
              </Text>
            </View>
          </View>
        </View>

        {/* 设置区 — 外壳固定亮色 */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: '#212121' }]}>
            {t('theme_edit_modal__settings')}
          </Text>

          {/* 主题名称 */}
          <View style={styles.inputRow}>
            <Text style={[styles.inputLabel, { color: '#212121' }]}>
              {t('theme_selector_modal__theme_name')}
            </Text>
            <TextInput
              style={[styles.textInput, { color: '#212121', backgroundColor: '#f5f5f5' }]}
              value={themeName}
              onChangeText={setThemeName}
              placeholder={t('theme_selector_modal__theme_name')}
              placeholderTextColor="#999999"
              maxLength={20}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          {/* 主题字体（随主题导出/导入） */}
          <View style={styles.inputRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.inputLabel, { color: '#212121' }]}>
                {t('theme_font_import')}
              </Text>
              <Text
                style={[styles.inputLabel, { color: '#999999', fontSize: 12 }]}
                numberOfLines={1}
              >
                {editingTheme.config.extInfo['font-name']
                  ? `当前：${editingTheme.config.extInfo['font-name']}`
                  : t('theme_font_none')}
              </Text>
            </View>
            {editingTheme.config.extInfo['font-family'] ? (
              <TouchableOpacity
                onPress={() => void handleRemoveFont()}
                activeOpacity={0.8}
                style={styles.fontActionBtn}
              >
                <Text size={13} color="#e05c5c">
                  {t('theme_font_remove')}
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={handleSelectFont}
              activeOpacity={0.8}
              style={[styles.fontActionBtn, { backgroundColor: '#4daf7c' }]}
            >
              <Text size={13} color="#ffffff">
                {t('theme_font_select')}
              </Text>
            </TouchableOpacity>
          </View>
          {/* 暗色蒙版开关 — 仅暗色模式显示 */}
          {editMode === 'dark' ? (
            <View style={styles.inputRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.inputLabel, { color: '#212121' }]}>
                  {t('theme_edit_modal__dark_mask')}
                </Text>
                <Text style={[styles.inputLabel, { color: '#999999', fontSize: 12 }]}>
                  {t('theme_edit_modal__dark_mask_desc')}
                </Text>
              </View>
              <TouchableOpacity
                onPress={handleToggleDarkMask}
                activeOpacity={0.8}
                style={{
                  width: 42,
                  height: 24,
                  borderRadius: 12,
                  backgroundColor: darkMaskOn ? '#4daf7c' : '#cccccc',
                  justifyContent: 'center',
                  paddingHorizontal: 2,
                }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    backgroundColor: '#fff',
                    transform: [{ translateX: darkMaskOn ? 18 : 0 }],
                  }}
                />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* 基础颜色组 — 外壳固定亮色，色块用 editingTheme 颜色 */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: '#212121' }]}>
            {t('theme_edit_modal__base_color')}
          </Text>
          <View style={styles.colorGrid}>
            {baseItems.map((item) => (
              <ColorItem
                key={item.key}
                label={t(item.labelKey as any)}
                color={getColorDisplay(item.key)}
                onPress={() => handleColorEdit(item.key)}
                textColor="#212121"
                borderColor="#e0e0e0"
              />
            ))}
          </View>
        </View>

        {/* 徽章颜色组 */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: '#212121' }]}>
            {t('theme_edit_modal__badge')}
          </Text>
          <View style={styles.colorGrid}>
            {badgeItems.map((item) => (
              <ColorItem
                key={item.key}
                label={t(item.labelKey as any)}
                color={getColorDisplay(item.key)}
                onPress={() => handleColorEdit(item.key)}
                textColor="#212121"
                borderColor="#e0e0e0"
              />
            ))}
          </View>
        </View>

        {/* 操作按钮 — 保存按钮用 editingTheme 主色，另存为按钮固定亮色边框 */}
        <View style={styles.actionBtns}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: '#ffffff', borderColor: '#cccccc' }]}
            onPress={() => setShowTemplatePicker(true)}
          >
            <Text color="#212121">选择模板</Text>
          </TouchableOpacity>
          {themeId ? (
            <TouchableOpacity
              style={[
                styles.actionBtn,
                { backgroundColor: '#ffffff', borderColor: getColorDisplay('primary') },
              ]}
              onPress={handleSaveNew}
            >
              <Text color={getColorDisplay('primary')}>{t('theme_edit_modal__save_new')}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: getColorDisplay('primary') }]}
            onPress={handleSave}
          >
            <Text color="#fff">{t('btn_save')}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      <FileSelect ref={fileSelectRef} />
      {/* 预设模板选择器 */}
      {showTemplatePicker ? (
        <TemplatePicker
          themes={defaultThemes as unknown as LX.Theme[]}
          onSelect={handleLoadTemplate}
          onClose={() => setShowTemplatePicker(false)}
          currentThemeId={editingTheme?.id}
        />
      ) : null}
    </SwipeBackView>
  )
})

const ColorItem = memo(
  ({
    label,
    color,
    onPress,
    textColor,
    borderColor,
  }: {
    label: string
    color: string
    onPress: () => void
    textColor: string
    borderColor: string
  }) => {
    return (
      <TouchableOpacity style={styles.colorItem} onPress={onPress} activeOpacity={0.7}>
        <View style={[styles.colorSwatch, { backgroundColor: color, borderColor: borderColor }]} />
        <Text
          style={[styles.colorLabel, { color: textColor }]}
          numberOfLines={2}
          allowFontScaling={false}
        >
          {label}
        </Text>
      </TouchableOpacity>
    )
  }
)

// 预设模板选择器 — 展示所有预设主题，用户可以查看参数并加载为编辑基础
// 预设主题本身是只读的，不能修改
interface TemplatePickerProps {
  themes: LX.Theme[]
  onSelect: (templateId: string) => void
  onClose: () => void
  currentThemeId?: string
}

const TemplatePicker = memo(
  ({ themes, onSelect, onClose, currentThemeId }: TemplatePickerProps) => {
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const selectedTheme = themes.find((t) => t.id === selectedId) || null

    return (
      <View style={templateStyles.overlay}>
        <View style={templateStyles.modal}>
          {/* 标题栏 */}
          <View style={templateStyles.header}>
            <TouchableOpacity onPress={onClose} style={templateStyles.closeBtn}>
              <Icon name="chevron-left" size={20} color="#212121" />
            </TouchableOpacity>
            <Text style={templateStyles.title} color="#212121">
              选择预设模板
            </Text>
            <View style={templateStyles.headerRight} />
          </View>

          {/* 单列模板列表 */}
          <ScrollView style={templateStyles.list} keyboardShouldPersistTaps="handled">
            <View style={templateStyles.grid}>
              {themes.map((theme) => {
                const isDark = theme.isDark
                const bgColor = isDark ? '#131313' : '#ffffff'
                const textColor = isDark ? '#e5e5e5' : '#212121'
                const primaryColor = rgbToHex(theme.config.themeColors['c-primary'])
                const fontColor = rgbToHex(theme.config.themeColors['c-1000'])
                const isSelected = selectedId === theme.id
                const isCurrent = currentThemeId === theme.id
                const expanded = selectedId === theme.id
                return (
                  <View key={theme.id} style={templateStyles.cardWrapper}>
                    <TouchableOpacity
                      style={[
                        templateStyles.card,
                        {
                          backgroundColor: bgColor,
                          borderColor: isSelected
                            ? primaryColor
                            : isCurrent
                              ? '#4daf7c'
                              : '#e0e0e0',
                          borderWidth: isSelected || isCurrent ? 2 : 1,
                        },
                      ]}
                      onPress={() => setSelectedId(expanded ? null : theme.id)}
                      activeOpacity={0.7}
                    >
                      <View style={templateStyles.cardRow}>
                        <View style={templateStyles.cardPreview}>
                          <View
                            style={[templateStyles.colorDot, { backgroundColor: primaryColor }]}
                          />
                          <View style={[templateStyles.colorDot, { backgroundColor: fontColor }]} />
                          <View
                            style={[
                              templateStyles.colorDot,
                              { backgroundColor: primaryColor, opacity: 0.5 },
                            ]}
                          />
                        </View>
                        <View style={templateStyles.cardInfo}>
                          <Text
                            style={[templateStyles.cardName, { color: textColor }]}
                            numberOfLines={1}
                          >
                            {theme.name}
                          </Text>
                          <View style={templateStyles.cardTagRow}>
                            {isDark ? (
                              <Text
                                style={[
                                  templateStyles.cardTag,
                                  { color: textColor, backgroundColor: 'rgba(255,255,255,0.1)' },
                                ]}
                              >
                                暗色
                              </Text>
                            ) : (
                              <Text
                                style={[
                                  templateStyles.cardTag,
                                  { color: textColor, backgroundColor: 'rgba(0,0,0,0.05)' },
                                ]}
                              >
                                亮色
                              </Text>
                            )}
                          </View>
                        </View>
                      </View>
                    </TouchableOpacity>

                    {/* 展开的详情 */}
                    {expanded ? (
                      <View
                        style={[
                          templateStyles.cardDetail,
                          { backgroundColor: isDark ? '#1a1a1a' : '#f8f8f8' },
                        ]}
                      >
                        <View style={templateStyles.colorList}>
                          <View style={templateStyles.colorRow}>
                            <View
                              style={[
                                templateStyles.colorSwatch,
                                {
                                  backgroundColor: rgbToHex(theme.config.themeColors['c-primary']),
                                },
                              ]}
                            />
                            <Text
                              style={templateStyles.colorLabel}
                              color={isDark ? '#ccc' : '#333'}
                            >
                              主色
                            </Text>
                            <Text
                              style={templateStyles.colorValue}
                              color={isDark ? '#999' : '#666'}
                            >
                              {rgbToHex(theme.config.themeColors['c-primary'])}
                            </Text>
                          </View>
                          <View style={templateStyles.colorRow}>
                            <View
                              style={[
                                templateStyles.colorSwatch,
                                { backgroundColor: rgbToHex(theme.config.themeColors['c-1000']) },
                              ]}
                            />
                            <Text
                              style={templateStyles.colorLabel}
                              color={isDark ? '#ccc' : '#333'}
                            >
                              字体色
                            </Text>
                            <Text
                              style={templateStyles.colorValue}
                              color={isDark ? '#999' : '#666'}
                            >
                              {rgbToHex(theme.config.themeColors['c-1000'])}
                            </Text>
                          </View>
                          <View style={templateStyles.colorRow}>
                            <View
                              style={[
                                templateStyles.colorSwatch,
                                {
                                  backgroundColor: rgbToHex(
                                    resolveColor(theme.config.extInfo['c-app-background'], theme)
                                  ),
                                },
                              ]}
                            />
                            <Text
                              style={templateStyles.colorLabel}
                              color={isDark ? '#ccc' : '#333'}
                            >
                              应用背景
                            </Text>
                            <Text
                              style={templateStyles.colorValue}
                              color={isDark ? '#999' : '#666'}
                            >
                              {rgbToHex(
                                resolveColor(theme.config.extInfo['c-app-background'], theme)
                              )}
                            </Text>
                          </View>
                          <View style={templateStyles.colorRow}>
                            <View
                              style={[
                                templateStyles.colorSwatch,
                                {
                                  backgroundColor: rgbToHex(
                                    resolveColor(theme.config.extInfo['c-main-background'], theme)
                                  ),
                                },
                              ]}
                            />
                            <Text
                              style={templateStyles.colorLabel}
                              color={isDark ? '#ccc' : '#333'}
                            >
                              内容背景
                            </Text>
                            <Text
                              style={templateStyles.colorValue}
                              color={isDark ? '#999' : '#666'}
                            >
                              {rgbToHex(
                                resolveColor(theme.config.extInfo['c-main-background'], theme)
                              )}
                            </Text>
                          </View>
                          <View style={templateStyles.colorRow}>
                            <View
                              style={[
                                templateStyles.colorSwatch,
                                {
                                  backgroundColor: rgbToHex(
                                    resolveColor(theme.config.extInfo['c-badge-primary'], theme)
                                  ),
                                },
                              ]}
                            />
                            <Text
                              style={templateStyles.colorLabel}
                              color={isDark ? '#ccc' : '#333'}
                            >
                              标签主色
                            </Text>
                            <Text
                              style={templateStyles.colorValue}
                              color={isDark ? '#999' : '#666'}
                            >
                              {rgbToHex(
                                resolveColor(theme.config.extInfo['c-badge-primary'], theme)
                              )}
                            </Text>
                          </View>
                        </View>

                        <TouchableOpacity
                          style={[
                            templateStyles.useBtn,
                            { backgroundColor: rgbToHex(theme.config.themeColors['c-primary']) },
                          ]}
                          onPress={() => onSelect(theme.id)}
                          activeOpacity={0.7}
                        >
                          <Text color="#ffffff" style={templateStyles.useBtnText}>
                            使用此模板
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                )
              })}
            </View>
          </ScrollView>
        </View>
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    height: scaleSizeH(48),
    borderBottomWidth: 1,
    paddingHorizontal: scaleSizeW(5),
  },
  headerBtn: {
    width: scaleSizeH(40),
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontSize: scaleSizeW(16),
    textAlign: 'center',
    fontWeight: 'bold',
  },
  headerRight: {
    flexDirection: 'row',
  },
  scrollView: {
    flex: 1,
  },
  previewSection: {
    padding: scaleSizeW(15),
  },
  previewRow: {
    flexDirection: 'row',
    gap: scaleSizeW(12),
  },
  previewCol: {
    flex: 1,
    alignItems: 'center',
  },
  previewLabel: {
    fontSize: scaleSizeW(12),
    marginBottom: scaleSizeH(6),
  },
  previewBox: {
    width: '100%',
    height: scaleSizeH(160),
    borderRadius: 8,
    borderWidth: 2,
    borderStyle: 'dashed',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewBgImage: {
    position: 'absolute',
    width: '100%',
    height: '100%',
  },
  previewEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewEditOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: scaleSizeH(32),
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewEditText: {
    fontWeight: '500',
  },
  previewBadges: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: scaleSizeW(10),
    marginTop: scaleSizeH(12),
    paddingTop: scaleSizeH(10),
    borderTopWidth: 1,
    borderTopColor: 'rgba(128,128,128,0.2)',
  },
  themeBadge: {
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(5),
    borderRadius: 4,
    minWidth: scaleSizeW(36),
    alignItems: 'center',
  },
  themeBadgeText: {
    fontSize: scaleSizeW(12),
    fontWeight: 'bold',
  },
  section: {
    width: '100%',
    padding: scaleSizeW(15),
    borderBottomWidth: 0,
  },
  sectionTitle: {
    fontSize: scaleSizeW(14),
    fontWeight: 'bold',
    marginBottom: scaleSizeH(12),
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: scaleSizeW(18),
  },
  colorItem: {
    width: scaleSizeW(76),
    alignItems: 'center',
  },
  colorSwatch: {
    width: scaleSizeW(56),
    height: scaleSizeW(56),
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: scaleSizeH(6),
  },
  colorLabel: {
    fontSize: scaleSizeW(12),
    textAlign: 'center',
    lineHeight: scaleSizeH(16),
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    paddingVertical: scaleSizeH(14),
  },
  inputLabel: {
    fontSize: scaleSizeW(14),
    flexShrink: 0,
    marginRight: scaleSizeW(8),
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    height: scaleSizeH(44),
    borderRadius: 4,
    paddingHorizontal: scaleSizeW(12),
    fontSize: scaleSizeW(14),
  },
  fontActionBtn: {
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(8),
    borderRadius: 4,
    marginLeft: scaleSizeW(6),
  },
  actionBtns: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: scaleSizeW(12),
    padding: scaleSizeW(15),
    paddingTop: scaleSizeH(20),
  },
  actionBtn: {
    flex: 1,
    paddingVertical: scaleSizeH(12),
    borderRadius: 4,
    alignItems: 'center',
    maxWidth: scaleSizeW(160),
  },
})

// 预设模板选择器样式
const templateStyles = createStyle({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    zIndex: 1000,
  },
  modal: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#ffffff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    height: scaleSizeH(48),
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    paddingHorizontal: scaleSizeW(5),
  },
  closeBtn: {
    width: scaleSizeH(40),
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontSize: scaleSizeW(17),
    fontWeight: '600',
    textAlign: 'center',
  },
  headerRight: {
    width: scaleSizeH(40),
  },
  list: {
    flex: 1,
  },
  grid: {
    padding: scaleSizeW(10),
    gap: scaleSizeH(8),
  },
  cardWrapper: {
    overflow: 'hidden',
    borderRadius: 6,
  },
  card: {
    borderRadius: 6,
    borderWidth: 1,
    padding: scaleSizeW(12),
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
  },
  cardPreview: {
    flexDirection: 'row',
    gap: scaleSizeW(4),
  },
  cardInfo: {
    flex: 1,
  },
  cardName: {
    fontSize: scaleSizeW(14),
    fontWeight: '500',
    marginBottom: scaleSizeH(4),
  },
  cardTagRow: {
    flexDirection: 'row',
    gap: scaleSizeW(6),
  },
  colorDot: {
    width: scaleSizeW(16),
    height: scaleSizeW(16),
    borderRadius: scaleSizeW(8),
  },
  cardTag: {
    fontSize: scaleSizeW(11),
    paddingHorizontal: scaleSizeW(6),
    paddingVertical: scaleSizeH(2),
    borderRadius: 3,
    overflow: 'hidden',
  },
  cardDetail: {
    padding: scaleSizeW(12),
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  colorList: {
    gap: scaleSizeH(10),
    marginBottom: scaleSizeH(16),
  },
  colorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
  },
  colorSwatch: {
    width: scaleSizeW(24),
    height: scaleSizeW(24),
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  colorLabel: {
    fontSize: scaleSizeW(13),
    width: scaleSizeW(70),
  },
  colorValue: {
    fontSize: scaleSizeW(12),
    flex: 1,
    fontFamily: 'monospace',
  },
  useBtn: {
    paddingVertical: scaleSizeH(12),
    borderRadius: 6,
    alignItems: 'center',
  },
  useBtnText: {
    fontSize: scaleSizeW(15),
    fontWeight: '600',
  },
})

export default ThemeEditor
