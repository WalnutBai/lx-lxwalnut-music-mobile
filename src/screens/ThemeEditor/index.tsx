import { memo, useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { View, ScrollView, StyleSheet, TouchableOpacity, TextInput, Image } from 'react-native'

import { useI18n } from '@/lang'
import { useStatusbarHeight } from '@/store/common/hook'
import { setComponentId, updateSetting } from '@/core/common'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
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
import { useSurface, useTheme } from '@/store/theme/hook'
import { privateStorageDirectoryPath, mkdir, copyFile, unlink } from '@/utils/fs'
import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { copyFontToTheme, removeThemeFont, THEME_FONT_DIR } from '@/core/theme/font'
import Slider from '@/components/common/Slider'

import { DARK_MASK_COLOR } from '@/theme'

const THEME_BG_DIR = privateStorageDirectoryPath + '/theme_images'

type BgOrient = 'portrait' | 'landscape'
const BG_FIELD: Record<BgOrient, 'bg-image' | 'bg-image-landscape'> = {
  portrait: 'bg-image',
  landscape: 'bg-image-landscape',
}
const BG_SLOTS = [
  { mode: 'light', orient: 'portrait', label: '亮·竖' },
  { mode: 'light', orient: 'landscape', label: '亮·横' },
  { mode: 'dark', orient: 'portrait', label: '暗·竖' },
  { mode: 'dark', orient: 'landscape', label: '暗·横' },
] as const

const toFullUri = (val: string | undefined): string => {
  if (!val || val === 'none') return ''
  if (val.startsWith('http') || val.startsWith('file://')) return val
  return `file://${THEME_BG_DIR}/${val}`
}

interface ColorItemConfig {
  key: string
  labelKey: string
  group: 'base' | 'container' | 'badge'
}

const COLOR_ITEMS: ColorItemConfig[] = [
  { key: 'primary', labelKey: 'theme_edit_modal__primary', group: 'base' },
  { key: 'font', labelKey: 'theme_edit_modal__font', group: 'base' },
  { key: 'pageBg', labelKey: 'theme_edit_modal__page_bg', group: 'container' },
  { key: 'appBg', labelKey: 'theme_edit_modal__app_bg', group: 'container' },
  { key: 'mainBg', labelKey: 'theme_edit_modal__main_bg', group: 'container' },
  { key: 'cardBg', labelKey: 'theme_edit_modal__card_bg', group: 'container' },
  { key: 'inputBg', labelKey: 'theme_edit_modal__input_bg', group: 'container' },
  { key: 'backdropBg', labelKey: 'theme_edit_modal__backdrop', group: 'container' },
  { key: 'appBarBg', labelKey: 'theme_edit_modal__app_bar', group: 'container' },
  { key: 'appBarFont', labelKey: 'theme_edit_modal__app_bar_font', group: 'container' },
  { key: 'musicBarBg', labelKey: 'theme_edit_modal__music_bar', group: 'container' },
  { key: 'musicBarFont', labelKey: 'theme_edit_modal__music_bar_font', group: 'container' },
  { key: 'badgePrimary', labelKey: 'theme_edit_modal__badge_primary', group: 'badge' },
  { key: 'badgeSecondary', labelKey: 'theme_edit_modal__badge_secondary', group: 'badge' },
]

const EXT_KEY_OF: Record<string, keyof LX.Theme['config']['extInfo']> = {
  pageBg: 'c-content-background',
  appBg: 'c-app-background',
  mainBg: 'c-main-background',
  cardBg: 'c-surface',
  inputBg: 'c-input-background',
  backdropBg: 'c-backdrop',
  appBarBg: 'c-app-bar',
  appBarFont: 'c-app-bar-font',
  musicBarBg: 'c-music-bar',
  musicBarFont: 'c-music-bar-font',
  badgePrimary: 'c-badge-primary',
  badgeSecondary: 'c-badge-secondary',
}

const mixSolid = (base: string, ratio: number, isDark: boolean): string => {
  const rgb = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(base)
  const hex = /^#([0-9a-f]{6})$/i.exec(base.trim())
  let r = 255
  let g = 255
  let b = 255
  if (rgb) {
    r = Math.round(+rgb[1])
    g = Math.round(+rgb[2])
    b = Math.round(+rgb[3])
  } else if (hex) {
    r = parseInt(hex[1].slice(0, 2), 16)
    g = parseInt(hex[1].slice(2, 4), 16)
    b = parseInt(hex[1].slice(4, 6), 16)
  }
  const t = isDark ? 255 : 0
  const mix = (c: number) =>
    Math.round(c * (1 - ratio) + t * ratio)
      .toString(16)
      .padStart(2, '0')
  return `#${mix(r)}${mix(g)}${mix(b)}`
}

const fallbackColorOf = (itemKey: string, config: LX.Theme['config'], theme: LX.Theme): string => {
  const colors = config.themeColors
  const contentBg = colors['c-primary-light-1000']
  switch (itemKey) {
    case 'pageBg':
      return contentBg
    case 'cardBg':
      return mixSolid(
        (config.extInfo['c-content-background'] as string) || contentBg,
        theme.isDark ? 0.06 : 0.04,
        theme.isDark
      )
    case 'inputBg':
      return colors['c-primary-light-400-alpha-700']
    case 'backdropBg':
      return (config.extInfo['c-content-background'] as string) || contentBg
    case 'appBarBg':
    case 'musicBarBg':
    case 'musicBarFont':
      return '#00000000'
    case 'appBarFont':
      return colors['c-850']
    case 'badgePrimary':
      return config.extInfo['c-badge-primary']
    case 'badgeSecondary':
      return config.extInfo['c-badge-secondary']
    default:
      return '#ffffff'
  }
}

const computeColorDisplay = (
  itemKey: string,
  config: LX.Theme['config'],
  theme: LX.Theme
): string => {
  if (itemKey === 'primary') return rgbToHex(config.themeColors['c-primary'])
  if (itemKey === 'font') return rgbToHex(config.themeColors['c-1000'])
  const extKey = EXT_KEY_OF[itemKey]
  if (!extKey) return '#ffffff'
  const declared = config.extInfo[extKey] as string | undefined
  if (declared) return rgbToHex(resolveColor(declared, theme))
  return rgbToHex(fallbackColorOf(itemKey, config, theme))
}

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

const toRgba = (color: string, alpha: number): string => {
  const hex = rgbToHex(color).replace('#', '')
  const r = parseInt(hex.slice(0, 2), 16)
  const g = parseInt(hex.slice(2, 4), 16)
  const b = parseInt(hex.slice(4, 6), 16)
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return color
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

type ThemeSeed = { primary: string; font: string; extInfo: LX.Theme['config']['extInfo'] }

const UPSTREAM_CUSTOM_THEME: ThemeSeed = {
  primary: '#D5D5D5',
  font: '#F5F2EB',
  extInfo: {
    'c-app-background': '#101419',
    'c-main-background': '#0000001F',
    'c-content-background': '#0000001F',
    'c-border-background': 'rgba(245,242,235,0.11)',
    'c-surface': '#00000038',
    'c-surface-elevated': '#0000004D',
    'c-surface-border': 'rgba(245,242,235,0.12)',
    'c-app-bar': '#0000002E',
    'c-app-bar-font': '#F5F2EB',
    'c-music-bar': '#1A2027EB',
    'c-music-bar-font': '#F8F5EE',
    'c-backdrop': '#0000009E',
    'c-input-background': '#00000033',
    'bg-image': '',
    'bg-image-landscape': '',
    'bg-image-position': 'center',
    'bg-image-size': 'cover',
    'c-badge-primary': 'var(c-primary)',
    'c-badge-secondary': '#54A5B8',
    'c-liked': '#FF7650',
    'bg-blur': '20',
    'bg-opacity': '60',
  },
}

const createNewTheme = (): LX.Theme => ({
  id: 'user_theme_' + Date.now(),
  name: '',
  isDark: false,
  isCustom: true,
  config: {
    themeColors: createThemeColors(
      UPSTREAM_CUSTOM_THEME.primary,
      UPSTREAM_CUSTOM_THEME.font,
      false
    ),
    extInfo: { ...UPSTREAM_CUSTOM_THEME.extInfo },
  },
  darkConfig: {
    themeColors: createThemeColors(UPSTREAM_CUSTOM_THEME.primary, UPSTREAM_CUSTOM_THEME.font, true),
    extInfo: { ...UPSTREAM_CUSTOM_THEME.extInfo },
  },
})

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
  const surface = useSurface()
  const [editingTheme, setEditingTheme] = useState<LX.Theme | null>(null)
  /*
    正在编辑的是「默认自带主题」：只允许改 4 张背景图 + 模糊度 / 透明度。
    颜色、模板、另存等一律不渲染（2026-11-07 用户要求）。
  */
  const [isPresetEdit, setIsPresetEdit] = useState(false)
  const [themeName, setThemeName] = useState('')
  const [editMode, setEditMode] = useState<'light' | 'dark'>(() =>
    themeState.theme.isDark ? 'dark' : 'light'
  )
  const [orient, setOrient] = useState<BgOrient>('portrait')
  const pickBgNum = (key: 'bg-blur' | 'bg-opacity', fallback: number) => {
    const pick = (raw: string | undefined): number | null => {
      if (raw == null || raw === '') return null
      const n = Number(raw)
      return Number.isFinite(n) ? n : null
    }
    const current = editMode === 'dark' ? editingTheme?.darkConfig : editingTheme?.config
    const other = editMode === 'dark' ? editingTheme?.config : editingTheme?.darkConfig
    return pick(current?.extInfo?.[key]) ?? pick(other?.extInfo?.[key]) ?? fallback
  }
  
  /*
    默认值与主题层（`theme/themes/index.ts`）保持一致：
      · 系统自带主题：模糊 30 / 透明度 0（用户 2026-11-07 要求）
      · 自定义主题：  模糊 0  / 透明度 100
    否则编辑器显示 0，实际生效却是 30，又会出现“参数不一致”。
  */
  const themeBlur = pickBgNum('bg-blur', isPresetEdit ? 30 : 20)
  const themeOpacity = pickBgNum('bg-opacity', isPresetEdit ? 0 : 60)
  const [blurDraft, setBlurDraft] = useState<number | null>(null)
  const [opacityDraft, setOpacityDraft] = useState<number | null>(null)
  const blurShown = blurDraft ?? themeBlur
  const opacityShown = opacityDraft ?? themeOpacity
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
  /**
   * 编辑预设主题时，记住它**原始的背景图键**（如 `landingMoon.png`）。
   * 长按删除某张图时用它回填 —— 删掉导入的图应该回落到主题自带背景，
   * 而不是写空字符串导致整页变成纯底色（2026-11-10 用户报的 bug）。
   */
  const presetBgRef = useRef<{
    light: { portrait: string; landscape: string }
    dark: { portrait: string; landscape: string }
  } | null>(null)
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
  const longPressedRef = useRef(false)

  const getActiveConfig = useCallback(
    (theme: LX.Theme): LX.Theme['config'] => {
      return editMode === 'light' ? theme.config : theme.darkConfig || theme.config
    },
    [editMode]
  )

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
        /*
          ⚠️ 2026-11-10 「编辑默认主题时，十有八九进成了用户自定义主题」。
          原因：第一次编辑预设后，当前生效的主题 id 已经变成**覆盖副本**
          （`user_theme_<预设id>`）。下次点「编辑主题」传进来的就是这个副本 id，
          而 `userThemes.find` 会命中它 —— 于是被判成“自定义主题”，
          颜色/模板/另存那一整套又冒出来了。

          先根据 id 形状判定：`user_theme_<某个预设id>` 就是“在编辑预设”。
        */
        const overrideBase = themeId.startsWith('user_theme_')
          ? themeId.slice('user_theme_'.length)
          : ''
        if (overrideBase && themes.some((t) => t.id === overrideBase)) setIsPresetEdit(true)

        targetTheme = userThemes.find((t) => t.id === themeId) || null
        if (!targetTheme) {
          const preset = themes.find((t) => t.id === themeId)
          if (preset) {
            /*
              2026-11-07 用户要求：**默认自带主题也可编辑**，但只能改
              「4 张背景图 + 模糊度 + 透明度」，颜色一律不能动。
              做法：给它建一份固定的覆盖副本（id = `user_theme_<预设id>`），
              下次再编辑同一个预设时直接打开这份，不会越存越多。
            */
            setIsPresetEdit(true)
            const existing = userThemes.find((t) => t.id === 'user_theme_' + preset.id)
            if (existing) {
              targetTheme = existing
            } else {
              targetTheme = copyTheme(preset)
              targetTheme.id = 'user_theme_' + preset.id
              targetTheme.name = preset.name
              targetTheme.isCustom = true
            }
          }
        }
      }
      // 记录预设原始的 4 个背景键（只有编辑预设时才有）
      const presetId =
        themeId && themeId.startsWith('user_theme_')
          ? themeId.slice('user_theme_'.length)
          : (themeId ?? '')
      const presetTheme = themes.find((t) => t.id === presetId)
      if (presetTheme) {
        const readKeys = (cfg?: LX.Theme['config']) => ({
          portrait: (cfg?.extInfo?.['bg-image'] as string) || '',
          landscape: (cfg?.extInfo?.['bg-image-landscape'] as string) || '',
        })
        presetBgRef.current = {
          light: readKeys(presetTheme.config),
          dark: readKeys(presetTheme.darkConfig ?? presetTheme.config),
        }
      }

      if (!targetTheme) {
        targetTheme = createNewTheme()
      } else {
        targetTheme = copyTheme(targetTheme)
        originalThemeRef.current = targetTheme
        const pUri = toFullUri(targetTheme.config.extInfo['bg-image'])
        const lUri = toFullUri(targetTheme.config.extInfo['bg-image-landscape'])
        targetTheme.config.extInfo['bg-image'] = pUri
        targetTheme.config.extInfo['bg-image-landscape'] = lUri
        setOriginBgs((prev) => ({ ...prev, light: { portrait: pUri, landscape: lUri } }))
        setPreviewUris((prev) => ({ ...prev, light: { portrait: pUri, landscape: lUri } }))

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
      const title = t(
        (COLOR_ITEMS.find((item) => item.key === itemKey)?.labelKey ?? 'color') as any
      )
      const currentColor = computeColorDisplay(
        itemKey,
        activeConfig,
        activeThemeForColor(editingTheme)
      )

      const newColor = await showColorPickerModal(currentColor, title)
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
        } else {
          const extKey = EXT_KEY_OF[itemKey]
          if (extKey) (target.extInfo as Record<string, string>)[extKey] = newColor
        }

        return newTheme
      })
    },
    [editingTheme, t, editMode, getActiveConfig, activeThemeForColor]
  )

  const getColorDisplay = useCallback(
    (itemKey: string): string => {
      if (!editingTheme) return '#ffffff'
      return computeColorDisplay(
        itemKey,
        getActiveConfig(editingTheme),
        activeThemeForColor(editingTheme)
      )
    },
    [editingTheme, getActiveConfig, activeThemeForColor]
  )

  const darkMaskOn = editMode === 'dark'

  const handleBlurChange = useCallback((value: number) => {
    setBlurDraft(value)
  }, [])
  const handleBlurComplete = useCallback(
    (value: number) => {
      setBlurDraft(null)
      setEditingTheme((prev) => {
        if (!prev) return prev
        const newTheme = copyTheme(prev)
        newTheme.config.extInfo['bg-blur'] = String(Math.round(value))
        if (newTheme.darkConfig) {
          newTheme.darkConfig.extInfo['bg-blur'] = String(Math.round(value))
        }
        return newTheme
      })
    },
    [editMode]
  )
  const handleOpacityChange = useCallback((value: number) => {
    setOpacityDraft(value)
  }, [])
  const handleOpacityComplete = useCallback(
    (value: number) => {
      setOpacityDraft(null)
      setEditingTheme((prev) => {
        if (!prev) return prev
        const newTheme = copyTheme(prev)
        
        newTheme.config.extInfo['bg-opacity'] = String(Math.round(value))
        if (newTheme.darkConfig) {
          newTheme.darkConfig.extInfo['bg-opacity'] = String(Math.round(value))
        }
        return newTheme
      })
    },
    [editMode]
  )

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

        const target =
          editMode === 'light'
            ? newTheme.config
            : newTheme.darkConfig ||
              (newTheme.darkConfig = {
                themeColors: { ...prev.config.themeColors },
                extInfo: { ...prev.config.extInfo },
              })
        target.themeColors = { ...source.config.themeColors }
        Object.values(EXT_KEY_OF).forEach((extKey) => {
          const value = source.config.extInfo[extKey] as string | undefined
          if (value) (target.extInfo as Record<string, string>)[extKey] = value
          else delete (target.extInfo as Record<string, string | undefined>)[extKey]
        })
        target.extInfo['c-liked'] = source.config.extInfo['c-liked'] || target.extInfo['c-liked']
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
              target.extInfo[BG_FIELD[orient]] = previewUri
              return newTheme
            })
          } catch (error: any) {
            console.error('[UI][theme_editor] pick_background_image_failed:', error instanceof Error ? error.message : error)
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
        /*
          方案 A（2026-11-10）：删掉导入的图 → **回填预设原始的键**，
          这样背景会回到「月里嫦娥」自带那张图，而不是变成纯底色。
          没有预设键（纯自定义主题）时才写空。
        */
        target.extInfo[BG_FIELD[orient]] = presetBgRef.current?.[editMode]?.[orient] ?? ''
        return newTheme
      })
    },
    [editMode]
  )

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

  const handleRemoveFont = useCallback(async () => {
    const currentTheme = editingThemeRef.current
    if (!currentTheme) return
    try {
      await removeThemeFont(currentTheme.id)
    } catch {}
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
    /*
      编辑的是**预设主题**时，改动落在它对应的覆盖副本上。
      为了让用户“点完成立刻看到效果”，这里顺手把当前主题切到这份副本；
      不切的话他看到的还是原预设，会以为又没生效。
    */
    if (isPresetEdit) updateSetting({ 'theme.id': savedTheme.id })
    void themeId
    void getTheme().then(applyTheme)
    void pop(componentId)
  }, [editingTheme, themeName, originBgs, t, componentId, themeId, isPresetEdit])

  const handleSaveNew = useCallback(async () => {
    if (!editingTheme) return
    if (!themeName.trim()) {
      toast(t('theme_edit_modal__name_required'))
      return
    }
    const newTheme = copyTheme(editingTheme)
    newTheme.id = 'user_theme_' + Date.now()
    newTheme.name = themeName.trim().substring(0, 20)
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
          target.extInfo[BG_FIELD[orient]] = ''
        }
      }
    }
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
    ;(['light', 'dark'] as const).forEach((mode) => {
      ;(['portrait', 'landscape'] as BgOrient[]).forEach((orient) => {
        if (tempPaths[mode][orient]) void unlink(tempPaths[mode][orient]).catch(() => {})
      })
    })
    void pop(componentId)
  }, [tempPaths, componentId])

  useBackHandler(() => {
    handleBack()
    return true
  }, 'ThemeEditor')

  if (!editingTheme) {
    return (
      <View
        style={[styles.container, { backgroundColor: themeState.theme['c-content-background'] }]}
      >
        <View style={{ height: statusBarHeight }} />
        <View style={styles.loadingContainer}>
          <Text color={themeState.theme['c-font']}>Loading...</Text>
        </View>
      </View>
    )
  }

  const fg = getColorDisplay('font')
  const primary = getColorDisplay('primary')
  const secondaryFg = toRgba(fg, 0.62)
  const activeUri = previewUris[editMode][orient]
  
  if (__DEV__) {
    console.log('[UI][theme_editor][dark_mask]', {
      editMode,
      darkMask: darkMaskOn ? 'always' : 'off(light)',
      previewUri: activeUri || '(empty)',
    })
  }
  const resolveExtBg = (key: 'c-app-background' | 'c-content-background'): string => {
    const config =
      editMode === 'dark' ? editingTheme.darkConfig || editingTheme.config : editingTheme.config
    const declared = config.extInfo[key] as string | undefined
    const fallback = config.themeColors['c-primary-light-1000']
    return rgbToHex(resolveColor(declared || fallback, activeThemeForColor(editingTheme)))
  }
  const appBg = resolveExtBg('c-app-background')
  const pageBg = resolveExtBg('c-content-background')
  const bgBlur = blurDraft !== null ? Math.round(blurShown / 5) * 5 : blurShown

  return (
    <View style={[styles.container, styles.editorBase]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: appBg }]} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: pageBg }]} />
      {activeUri ? (
        <Image
          source={{ uri: activeUri }}
          style={[styles.bgImage, { opacity: opacityShown / 100 }]}
          resizeMode="cover"
          blurRadius={bgBlur}
          fadeDuration={0}
        />
      ) : null}
      {editMode === 'dark' && darkMaskOn ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: DARK_MASK_COLOR }]}
        />
      ) : null}
      <View style={{ height: statusBarHeight }} />
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBack} style={styles.headerBtn}>
          <Icon name="chevron-left" size={20} color={fg} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: fg }]} numberOfLines={1}>
          {themeId ? t('theme_edit_modal__title_edit') : t('theme_edit_modal__title_add')}
        </Text>
        <TouchableOpacity
          onPress={() => void handleSave()}
          style={styles.headerBtn}
          activeOpacity={0.6}
        >
          <Text size={14} color={primary}>
            完成
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* 预设主题：不显示「名称 / 字体」这两行（只让改图与滑杆） */}
        {isPresetEdit ? null : (
        <View style={styles.topMeta}>
          <View style={styles.row}>
            <Text size={12} color={fg} style={styles.rowLabel}>
              {t('theme_selector_modal__theme_name')}
            </Text>
            <TextInput
              style={[
                styles.textInput,
                {
                  color: themeState.theme['c-font'],
                  backgroundColor: surface.surface,
                  borderColor: surface.border,
                  borderWidth: StyleSheet.hairlineWidth,
                  // 跟随主题自定义字体
                  ...(themeState.theme['font-family']
                    ? { fontFamily: CUSTOM_FONT_FAMILY }
                    : null),
                },
              ]}
              value={themeName}
              onChangeText={setThemeName}
              placeholder={t('theme_selector_modal__theme_name')}
              placeholderTextColor={themeState.theme['c-font-label']}
              placeholderTextStyle={
                themeState.theme['font-family']
                  ? { fontFamily: CUSTOM_FONT_FAMILY }
                  : undefined
              }
              maxLength={20}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View style={styles.row}>
            <Text size={12} color={fg} style={styles.rowLabel}>
              {t('theme_font_import')}
            </Text>
            <Text size={10} color={secondaryFg} numberOfLines={1} style={styles.rowValue}>
              {editingTheme.config.extInfo['font-name']
                ? `当前：${editingTheme.config.extInfo['font-name']}`
                : t('theme_font_none')}
            </Text>
            {editingTheme.config.extInfo['font-family'] ? (
              <TouchableOpacity
                onPress={() => void handleRemoveFont()}
                activeOpacity={0.8}
                style={styles.textBtn}
              >
                <Text size={10} color="#e05c5c">
                  {t('theme_font_remove')}
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={handleSelectFont}
              activeOpacity={0.8}
              style={[styles.smallBtn, { borderColor: toRgba(fg, 0.28) }]}
            >
              <Text size={10} color={fg}>
                {t('theme_font_select')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        )}

        <TouchableOpacity
          style={[
            styles.heroBox,
            { borderColor: toRgba(fg, 0.22), backgroundColor: toRgba(fg, 0.08) },
          ]}
          activeOpacity={0.85}
          onPress={() => {
            if (longPressedRef.current) {
              longPressedRef.current = false
              return
            }
            handleSelectBgImage(orient)
          }}
          onLongPress={
            activeUri
              ? () => {
                  longPressedRef.current = true
                  handleRemoveBgImage(orient)
                }
              : undefined
          }
        >
          {activeUri ? (
            <>
              <Image source={{ uri: activeUri }} style={styles.heroImage} resizeMode="cover" />
              {editMode === 'dark' && darkMaskOn ? (
                <View style={[styles.heroMask, { backgroundColor: DARK_MASK_COLOR }]} />
              ) : null}
              <View style={styles.heroHint}>
                <Text size={11} color="#ffffff">
                  {t('theme_edit_modal__bg_image_change')}
                </Text>
              </View>
            </>
          ) : (
            <View style={styles.heroEmpty}>
              <Text size={26} color={primary}>
                {'+'}
              </Text>
              <Text size={11} color={secondaryFg} style={styles.heroEmptyText}>
                {t('theme_edit_modal__bg_image_change')}
              </Text>
            </View>
          )}
        </TouchableOpacity>

        <View style={styles.slotRow}>
          {BG_SLOTS.map(({ mode, orient: slotOrient, label }) => {
            const uri = previewUris[mode][slotOrient]
            const active = editMode === mode && orient === slotOrient
            return (
              <TouchableOpacity
                key={`${mode}_${slotOrient}`}
                style={styles.slotItem}
                activeOpacity={0.7}
                onPress={() => {
                  setEditMode(mode)
                  setOrient(slotOrient)
                }}
              >
                <View style={[styles.slotBox, { borderColor: active ? primary : toRgba(fg, 0.2) }]}>
                  {uri ? (
                    <Image source={{ uri }} style={styles.slotImage} resizeMode="cover" />
                  ) : (
                    <View
                      style={[
                        styles.slotImage,
                        styles.slotEmpty,
                        { backgroundColor: toRgba(fg, 0.08) },
                      ]}
                    >
                      <Text size={12} color={secondaryFg}>
                        {'+'}
                      </Text>
                    </View>
                  )}
                </View>
                <Text size={9} color={active ? primary : secondaryFg}>
                  {label}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>

        <View style={styles.sliderRow}>
          <Text size={12} color={fg} style={styles.sliderLabel}>
            {'模糊度'}
          </Text>
          <Slider
            value={blurShown}
            minimumValue={0}
            maximumValue={30}
            step={1}
            onValueChange={handleBlurChange}
            onSlidingComplete={handleBlurComplete}
          />
          <Text size={11} color={secondaryFg} style={styles.sliderValue}>
            {Math.round(blurShown)}
          </Text>
        </View>
        <View style={styles.sliderRow}>
          <Text size={12} color={fg} style={styles.sliderLabel}>
            {'透明度'}
          </Text>
          <Slider
            value={opacityShown}
            minimumValue={30}
            maximumValue={100}
            step={1}
            onValueChange={handleOpacityChange}
            onSlidingComplete={handleOpacityComplete}
          />
          <Text size={11} color={secondaryFg} style={styles.sliderValue}>
            {Math.round(opacityShown)}
          </Text>
        </View>

        {/* 预设主题：颜色一律不可编辑（连“亮色/暗色”这组颜色切换也不显示） */}
        {isPresetEdit ? null : (
        <View style={styles.modeRow}>
          <Text size={11} color={secondaryFg}>
            {'颜色'}
          </Text>
          <View style={styles.modePills}>
            {(['light', 'dark'] as const).map((mode) => {
              const active = editMode === mode
              return (
                <TouchableOpacity
                  key={mode}
                  style={[
                    styles.modePill,
                    {
                      borderColor: active ? primary : toRgba(fg, 0.2),
                      backgroundColor: active ? toRgba(primary, 0.16) : 'transparent',
                    },
                  ]}
                  activeOpacity={0.8}
                  onPress={() => setEditMode(mode)}
                >
                  <Text size={10} color={active ? primary : secondaryFg}>
                    {mode === 'light' ? '亮色' : '暗色'}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>
        </View>
        )}

        {isPresetEdit ? null : (
        <View style={styles.colorGrid}>
          {COLOR_ITEMS.map((item) => (
            <ColorItem
              key={item.key}
              label={t(item.labelKey as any)}
              color={getColorDisplay(item.key)}
              onPress={() => void handleColorEdit(item.key)}
              textColor={fg}
              subTextColor={secondaryFg}
            />
          ))}
        </View>
        )}

        {/* 预设主题：模板 / 另存为新主题这些都不再提供 */}
        {isPresetEdit ? null : (
        <View style={styles.actionBtns}>
          <TouchableOpacity
            style={[
              styles.ghostBtn,
              {
                backgroundColor: surface.surface,
                borderColor: surface.border,
                borderWidth: StyleSheet.hairlineWidth,
              },
            ]}
            onPress={() => setShowTemplatePicker(true)}
            activeOpacity={0.7}
          >
            <Text size={12} color={themeState.theme['c-primary']}>
              选择模板
            </Text>
          </TouchableOpacity>
          {themeId ? (
            <TouchableOpacity
              style={[
                styles.ghostBtn,
                {
                  backgroundColor: surface.surface,
                  borderColor: surface.border,
                  borderWidth: StyleSheet.hairlineWidth,
                },
              ]}
              onPress={() => void handleSaveNew()}
              activeOpacity={0.7}
            >
              <Text size={12} color={themeState.theme['c-primary']}>
                {t('theme_edit_modal__save_new')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
        )}
      </ScrollView>
      <FileSelect ref={fileSelectRef} />
      {!isPresetEdit && showTemplatePicker ? (
        <TemplatePicker
          themes={defaultThemes as unknown as LX.Theme[]}
          onSelect={handleLoadTemplate}
          onClose={() => setShowTemplatePicker(false)}
          currentThemeId={editingTheme?.id}
        />
      ) : null}
    </View>
  )
})

const Checkerboard = memo(() => (
  <View style={styles.checkerboard}>
    <View style={styles.checkerRow}>
      <View style={[styles.checkerCell, styles.checkerCellDark]} />
      <View style={styles.checkerCell} />
    </View>
    <View style={styles.checkerRow}>
      <View style={styles.checkerCell} />
      <View style={[styles.checkerCell, styles.checkerCellDark]} />
    </View>
  </View>
))

const ColorItem = memo(
  ({
    label,
    color,
    onPress,
    textColor,
    subTextColor,
  }: {
    label: string
    color: string
    onPress: () => void
    textColor: string
    subTextColor: string
  }) => {
    return (
      <TouchableOpacity style={styles.colorItem} onPress={onPress} activeOpacity={0.7}>
        <Text size={11} color={textColor} numberOfLines={1} allowFontScaling={false}>
          {label}
        </Text>
        <View style={styles.colorValueRow}>
          <View style={[styles.colorSwatch, { borderColor: subTextColor }]}>
            <Checkerboard />
            <View style={[styles.colorSwatchFill, { backgroundColor: color }]} />
          </View>
          <Text
            size={9}
            color={subTextColor}
            numberOfLines={1}
            allowFontScaling={false}
            style={styles.colorHex}
          >
            {color.toUpperCase()}
          </Text>
        </View>
      </TouchableOpacity>
    )
  }
)

interface TemplatePickerProps {
  themes: LX.Theme[]
  onSelect: (templateId: string) => void
  onClose: () => void
  currentThemeId?: string
}

const TemplatePicker = memo(
  ({ themes, onSelect, onClose, currentThemeId }: TemplatePickerProps) => {
    const theme = useTheme()
    const [selectedId, setSelectedId] = useState<string | null>(null)

    return (
      <View style={templateStyles.overlay}>
        <View style={[templateStyles.modal, { backgroundColor: theme['c-popup-background'] }]}>
          <View style={templateStyles.header}>
            <TouchableOpacity onPress={onClose} style={templateStyles.closeBtn}>
              <Icon name="chevron-left" size={20} color={theme['c-font']} />
            </TouchableOpacity>
            <Text style={templateStyles.title} color={theme['c-font']}>
              选择预设模板
            </Text>
            <View style={templateStyles.headerRight} />
          </View>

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
  editorBase: {
    backgroundColor: '#000000',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bgImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    paddingHorizontal: 4,
  },
  headerBtn: {
    width: 40,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: 'bold',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  heroBox: {
    alignSelf: 'center',
    width: 150,
    height: 210,
    marginTop: 12,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  heroMask: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  heroHint: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  heroEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroEmptyText: {
    marginTop: 3,
  },
  slotRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
    paddingHorizontal: 16,
  },
  slotItem: {
    flex: 1,
    alignItems: 'center',
  },
  slotBox: {
    width: '100%',
    height: 32,
    borderRadius: 5,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  slotImage: {
    width: '100%',
    height: '100%',
  },
  slotEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 2,
  },
  sliderLabel: {
    width: 38,
  },
  sliderValue: {
    width: 24,
    textAlign: 'right',
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 14,
  },
  modePills: {
    flexDirection: 'row',
    gap: 6,
  },
  modePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9,
    borderWidth: 1,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 8,
  },
  colorItem: {
    flexBasis: '47%',
    marginBottom: 12,
  },
  colorValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  colorSwatch: {
    width: 44,
    height: 30,
    borderWidth: 1,
    overflow: 'hidden',
  },
  colorSwatchFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  colorHex: {
    flexShrink: 1,
    marginLeft: 6,
  },
  checkerboard: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  checkerRow: {
    flex: 1,
    flexDirection: 'row',
  },
  checkerCell: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  checkerCellDark: {
    backgroundColor: '#d5d5d5',
  },
  extra: {
    paddingHorizontal: 16,
    marginTop: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
  },
  rowLabel: {
    width: 62,
    flexShrink: 0,
  },
  rowValue: {
    flex: 1,
    marginRight: 6,
  },
  topMeta: {
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  
  textInput: {
    flex: 1,
    minWidth: 0,
    height: 36,
    borderRadius: 8,
    borderWidth: 0,
    paddingHorizontal: 10,
    includeFontPadding: false,
  },
  textBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  smallBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: 'transparent',
    marginLeft: 6,
  },
  switch: {
    width: 38,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  switchThumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#ffffff',
  },
  switchThumbOn: {
    transform: [{ translateX: 16 }],
  },
  actionBtns: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  ghostBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
})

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
