import { memo, useState, useEffect, useCallback, useRef } from 'react'
import { View, ScrollView, TouchableOpacity, TextInput, Switch, Image } from 'react-native'

import { useTheme } from '@/store/theme/hook'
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
import {
  privateStorageDirectoryPath,
  mkdir,
  copyFile,
  unlink,
} from '@/utils/fs'
import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import SwipeBackView from '@/components/common/SwipeBackView'
import { useBackHandler } from '@/utils/hooks/useBackHandler'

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
    const a = Math.round(parseFloat(aMatch[1]) * 255).toString(16).padStart(2, '0')
    return `#${r}${g}${b}${a}`
  }
  return `#${r}${g}${b}`
}

// 获取默认主题（green）的对应颜色，用于重置功能
const getDefaultColor = (itemKey: string): string => {
  const green = defaultThemes[0] as unknown as LX.Theme
  if (itemKey === 'primary') return rgbToHex(green.config.themeColors['c-primary'])
  if (itemKey === 'font') return rgbToHex(green.config.themeColors['c-1000'])
  if (itemKey === 'appBg') return rgbToHex(resolveColor(green.config.extInfo['c-app-background'], green))
  if (itemKey === 'mainBg') return rgbToHex(resolveColor(green.config.extInfo['c-main-background'], green))
  if (itemKey === 'badgePrimary') return rgbToHex(resolveColor(green.config.extInfo['c-badge-primary'], green))
  if (itemKey === 'badgeSecondary') return rgbToHex(green.config.extInfo['c-badge-secondary'])
  return '#ffffff'
}

const createNewTheme = (): LX.Theme => {
  const baseTheme: LX.Theme = {
    id: 'user_theme_' + Date.now(),
    name: '',
    isDark: false,
    isCustom: true,
    config: {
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
    },
  }
  return baseTheme
}

const copyTheme = (theme: LX.Theme): LX.Theme => {
  return {
    ...theme,
    config: {
      ...theme.config,
      extInfo: { ...theme.config.extInfo },
      themeColors: { ...theme.config.themeColors },
    },
  }
}

interface ThemeEditorProps {
  componentId: string
  themeId?: string
}

const ThemeEditor = memo(({ componentId, themeId }: ThemeEditorProps) => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const [editingTheme, setEditingTheme] = useState<LX.Theme | null>(null)
  const [themeName, setThemeName] = useState('')
  const [isDark, setIsDark] = useState(false)
  const [originBgs, setOriginBgs] = useState<{ portrait: string; landscape: string }>({ portrait: '', landscape: '' })
  const [tempPaths, setTempPaths] = useState<{ portrait: string; landscape: string }>({ portrait: '', landscape: '' })
  const [previewUris, setPreviewUris] = useState<{ portrait: string; landscape: string }>({ portrait: '', landscape: '' })
  const fileSelectRef = useRef<FileSelectType>(null)
  const originalThemeRef = useRef<LX.Theme | null>(null)
  // 用 ref 存储最新状态，避免 FileSelect 回调闭包过期
  const editingThemeRef = useRef<LX.Theme | null>(null)
  const tempPathsRef = useRef<{ portrait: string; landscape: string }>({ portrait: '', landscape: '' })
  useEffect(() => { editingThemeRef.current = editingTheme }, [editingTheme])
  useEffect(() => { tempPathsRef.current = tempPaths }, [tempPaths])

  useEffect(() => {
    setComponentId(COMPONENT_IDS.THEME_EDITOR, componentId)
    void getAllThemes().then(({ themes, userThemes }) => {
      let targetTheme: LX.Theme | null = null
      if (themeId) {
        targetTheme = userThemes.find((t) => t.id === themeId) || null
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
        setOriginBgs({ portrait: pUri, landscape: lUri })
        setPreviewUris({ portrait: pUri, landscape: lUri })
      }
      setEditingTheme(targetTheme)
      setThemeName(targetTheme.name)
      setIsDark(targetTheme.isDark)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const applyPrimaryColor = useCallback(
    (color: string, fontColor: string, dark: boolean) => {
      setEditingTheme((prev) => {
        if (!prev) return prev
        const newTheme = copyTheme(prev)
        newTheme.config.themeColors = createThemeColors(color, fontColor, dark)
        return newTheme
      })
    },
    []
  )

  const handleColorEdit = useCallback(
    async (itemKey: string) => {
      if (!editingTheme) return
      let currentColor = '#ffffff'
      let title = t(itemKey as any) || '颜色'

      if (itemKey === 'primary') {
        currentColor = rgbToHex(editingTheme.config.themeColors['c-primary'])
        title = t('theme_edit_modal__primary')
      } else if (itemKey === 'font') {
        currentColor = rgbToHex(editingTheme.config.themeColors['c-1000'])
        title = t('theme_edit_modal__font')
      } else if (itemKey === 'appBg') {
        currentColor = rgbToHex(resolveColor(editingTheme.config.extInfo['c-app-background'], editingTheme))
        title = t('theme_edit_modal__app_bg')
      } else if (itemKey === 'mainBg') {
        currentColor = rgbToHex(resolveColor(editingTheme.config.extInfo['c-main-background'], editingTheme))
        title = t('theme_edit_modal__main_bg')
      } else if (itemKey === 'badgePrimary') {
        currentColor = rgbToHex(resolveColor(editingTheme.config.extInfo['c-badge-primary'], editingTheme))
        title = t('theme_edit_modal__badge_primary')
      } else if (itemKey === 'badgeSecondary') {
        currentColor = rgbToHex(editingTheme.config.extInfo['c-badge-secondary'])
        title = t('theme_edit_modal__badge_secondary')
      }

      const newColor = await showColorPickerModal(currentColor, title, getDefaultColor(itemKey))
      if (!newColor) return

      setEditingTheme((prev) => {
        if (!prev) return prev
        const newTheme = copyTheme(prev)

        if (itemKey === 'primary') {
          newTheme.config.themeColors = createThemeColors(
            newColor,
            newTheme.config.themeColors['c-1000'],
            newTheme.isDark
          )
        } else if (itemKey === 'font') {
          newTheme.config.themeColors = createThemeColors(
            newTheme.config.themeColors['c-primary'],
            newColor,
            newTheme.isDark
          )
        } else if (itemKey === 'appBg') {
          newTheme.config.extInfo['c-app-background'] = newColor
        } else if (itemKey === 'mainBg') {
          newTheme.config.extInfo['c-main-background'] = newColor
        } else if (itemKey === 'badgePrimary') {
          newTheme.config.extInfo['c-badge-primary'] = newColor
        } else if (itemKey === 'badgeSecondary') {
          newTheme.config.extInfo['c-badge-secondary'] = newColor
        }

        return newTheme
      })
    },
    [editingTheme, t]
  )

  const getColorDisplay = useCallback(
    (itemKey: string): string => {
      if (!editingTheme) return '#ffffff'
      if (itemKey === 'primary') return rgbToHex(editingTheme.config.themeColors['c-primary'])
      if (itemKey === 'font') return rgbToHex(editingTheme.config.themeColors['c-1000'])
      if (itemKey === 'appBg')
        return rgbToHex(resolveColor(editingTheme.config.extInfo['c-app-background'], editingTheme))
      if (itemKey === 'mainBg')
        return rgbToHex(resolveColor(editingTheme.config.extInfo['c-main-background'], editingTheme))
      if (itemKey === 'badgePrimary')
        return rgbToHex(resolveColor(editingTheme.config.extInfo['c-badge-primary'], editingTheme))
      if (itemKey === 'badgeSecondary')
        return rgbToHex(editingTheme.config.extInfo['c-badge-secondary'])
      return '#ffffff'
    },
    [editingTheme]
  )

  const handleDarkChange = useCallback(
    (val: boolean) => {
      setIsDark(val)
      setEditingTheme((prev) => {
        if (!prev) return prev
        const newTheme = copyTheme(prev)
        newTheme.isDark = val
        newTheme.config.themeColors = createThemeColors(
          newTheme.config.themeColors['c-primary'],
          newTheme.config.themeColors['c-1000'],
          val
        )
        return newTheme
      })
    },
    []
  )

  const handleSelectBgImage = useCallback((orient: BgOrient) => {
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
          const oldTempPath = tempPathsRef.current[orient]
          if (oldTempPath) {
            void unlink(oldTempPath).catch(() => {})
          }
          setTempPaths((prev) => ({ ...prev, [orient]: newPath }))
          const previewUri = `file://${newPath}`
          setPreviewUris((prev) => ({ ...prev, [orient]: previewUri }))
          console.log('[ThemeEditor] Selected bg image:', { orient, path, newPath, previewUri })
          setEditingTheme((prev) => {
            if (!prev) return prev
            const newTheme = copyTheme(prev)
            // 与 CustomBg 一致：直接存完整 file:// URI，避免后续路径拼接出错
            newTheme.config.extInfo[BG_FIELD[orient]] = previewUri
            return newTheme
          })
        } catch (error: any) {
          console.error('选择背景图片失败:', error)
          toast(t('theme_edit_modal__bg_image_error') || `设置背景图片失败: ${error.message}`)
        }
      }
    )
  }, [t])

  const handleRemoveBgImage = useCallback((orient: BgOrient) => {
    const oldTempPath = tempPathsRef.current[orient]
    if (oldTempPath) {
      void unlink(oldTempPath).catch(() => {})
      setTempPaths((prev) => ({ ...prev, [orient]: '' }))
    }
    setPreviewUris((prev) => ({ ...prev, [orient]: '' }))
    setEditingTheme((prev) => {
      if (!prev) return prev
      const newTheme = copyTheme(prev)
      newTheme.config.extInfo[BG_FIELD[orient]] = ''
      return newTheme
    })
  }, [])

  const handleSave = useCallback(async () => {
    if (!editingTheme) return
    if (!themeName.trim()) {
      toast(t('theme_edit_modal__name_required'))
      return
    }
    const savedTheme = copyTheme(editingTheme)
    savedTheme.name = themeName.trim().substring(0, 20)
    await saveTheme(savedTheme)
    // 删除已更换/移除的旧背景图文件（竖屏+横屏）
    ;(['portrait', 'landscape'] as BgOrient[]).forEach((orient) => {
      const origin = originBgs[orient]
      const current = (savedTheme.config.extInfo[BG_FIELD[orient]] as string) || ''
      if (origin && current !== origin) {
        void unlink(origin.replace(/^file:\/\//, '')).catch(() => {})
      }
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
    // 复制竖屏+横屏临时图到新主题专属文件
    for (const orient of ['portrait', 'landscape'] as BgOrient[]) {
      const tmp = tempPaths[orient]
      if (tmp) {
        const extension = tmp.split('.').pop() || 'jpg'
        const newFileName = `${newTheme.id}_${orient}_${Date.now()}.${extension}`
        const newPath = `${THEME_BG_DIR}/${newFileName}`
        await copyFile(tmp, newPath)
        newTheme.config.extInfo[BG_FIELD[orient]] = `file://${newPath}`
      }
    }
    await saveTheme(newTheme)
    toast(t('theme_edit_modal__save_success'))
    void pop(componentId)
  }, [editingTheme, themeName, tempPaths, t, componentId])

  const handleBack = useCallback(() => {
    // 丢弃未保存的临时图（竖屏+横屏）
    ;(['portrait', 'landscape'] as BgOrient[]).forEach((orient) => {
      if (tempPaths[orient]) void unlink(tempPaths[orient]).catch(() => {})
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
      <View style={[styles.container, { backgroundColor: theme['c-content-background'] }]}>
        <View style={{ height: statusBarHeight }} />
        <View style={styles.loadingContainer}>
          <Text color={theme['c-font']}>Loading...</Text>
        </View>
      </View>
    )
  }

  const baseItems = COLOR_ITEMS.filter((item) => item.group === 'base')
  const badgeItems = COLOR_ITEMS.filter((item) => item.group === 'badge')

  return (
    <SwipeBackView onBack={handleBack} style={[{ backgroundColor: theme['c-content-background'] }]}>
      <View style={{ height: statusBarHeight }} />
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme['c-divider'] }]}>
        <TouchableOpacity onPress={handleBack} style={styles.headerBtn}>
          <Icon name="chevron-left" size={20} color={theme['c-font']} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme['c-font'] }]} numberOfLines={1}>
          {themeId ? t('theme_edit_modal__title_edit') : t('theme_edit_modal__title_add')}
        </Text>
        {/* 移除主题按钮已删除（长按主题列表项即可删除） */}
        <View style={styles.headerRight} />
      </View>

      <ScrollView style={styles.scrollView} keyboardShouldPersistTaps="handled">
        {/* 预览区 - 背景图片选择（竖屏 + 横屏） + 徽章预览 */}
        <View style={[styles.previewSection, { backgroundColor: getColorDisplay('mainBg') }]}>
          <View style={styles.previewRow}>
            {(['portrait', 'landscape'] as BgOrient[]).map((orient) => {
              const uri = previewUris[orient]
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
                    onPress={() => handleSelectBgImage(orient)}
                    onLongPress={uri ? () => handleRemoveBgImage(orient) : undefined}
                  >
                    {uri ? (
                      <>
                        <Image
                          source={{ uri }}
                          style={styles.previewBgImage}
                          resizeMode="cover"
                          onLoad={() => console.log('[ThemeEditor] Preview loaded:', orient, uri)}
                          onError={(e) => console.error('[ThemeEditor] Preview error:', orient, e.nativeEvent, uri)}
                        />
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
                      </View>
                    )}
                  </TouchableOpacity>
                </View>
              )
            })}
          </View>

          {/* 徽章预览 */}
          <View style={styles.previewBadges}>
            <View
              style={[
                styles.themeBadge,
                { backgroundColor: getColorDisplay('badgePrimary') },
              ]}
            >
              <Text style={styles.themeBadgeText} color="#fff">
                {'HQ'}
              </Text>
            </View>
            <View
              style={[
                styles.themeBadge,
                { backgroundColor: getColorDisplay('badgeSecondary') },
              ]}
            >
              <Text style={styles.themeBadgeText} color="#fff">
                {'SQ'}
              </Text>
            </View>
          </View>
        </View>

        {/* 设置区 */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: getColorDisplay('font') }]}>
            {t('theme_edit_modal__settings')}
          </Text>

          {/* 主题名称 */}
          <View style={styles.inputRow}>
            <Text style={[styles.inputLabel, { color: getColorDisplay('font') }]}>
              {t('theme_selector_modal__theme_name')}
            </Text>
            <TextInput
              style={[styles.textInput, { color: getColorDisplay('font'), backgroundColor: getColorDisplay('mainBg') }]}
              value={themeName}
              onChangeText={setThemeName}
              placeholder={t('theme_selector_modal__theme_name')}
              placeholderTextColor={theme['c-font-label']}
              maxLength={20}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          {/* 暗色主题开关 */}
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: getColorDisplay('font') }]}>
              {t('theme_edit_modal__dark')}
            </Text>
            <Switch
              value={isDark}
              onValueChange={handleDarkChange}
              trackColor={{ false: '#767577', true: getColorDisplay('primary') }}
              thumbColor={isDark ? '#fff' : '#f4f3f4'}
            />
          </View>
        </View>

        {/* 基础颜色组 */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: getColorDisplay('font') }]}>
            {t('theme_edit_modal__base_color')}
          </Text>
          <View style={styles.colorGrid}>
            {baseItems.map((item) => (
              <ColorItem
                key={item.key}
                label={t(item.labelKey as any)}
                color={getColorDisplay(item.key)}
                onPress={() => handleColorEdit(item.key)}
                theme={theme}
              />
            ))}
          </View>
        </View>

        {/* 徽章颜色组 */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: getColorDisplay('font') }]}>
            {t('theme_edit_modal__badge')}
          </Text>
          <View style={styles.colorGrid}>
            {badgeItems.map((item) => (
              <ColorItem
                key={item.key}
                label={t(item.labelKey as any)}
                color={getColorDisplay(item.key)}
                onPress={() => handleColorEdit(item.key)}
                theme={theme}
              />
            ))}
          </View>
        </View>

        {/* 操作按钮 */}
        <View style={styles.actionBtns}>
          {themeId ? (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: getColorDisplay('mainBg'), borderColor: getColorDisplay('primary') }]}
              onPress={handleSaveNew}
            >
              <Text color={getColorDisplay('font')}>{t('theme_edit_modal__save_new')}</Text>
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
    </SwipeBackView>
  )
})

const ColorItem = memo(
  ({
    label,
    color,
    onPress,
    theme,
  }: {
    label: string
    color: string
    onPress: () => void
    theme: LX.ActiveTheme
  }) => {
    return (
      <TouchableOpacity style={styles.colorItem} onPress={onPress} activeOpacity={0.7}>
        <View
          style={[
            styles.colorSwatch,
            { backgroundColor: color, borderColor: theme['c-primary-light-100-alpha-300'] },
          ]}
        />
        <Text
          style={[styles.colorLabel, { color: theme['c-font'] }]}
          numberOfLines={2}
          allowFontScaling={false}
        >
          {label}
        </Text>
      </TouchableOpacity>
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
    paddingVertical: scaleSizeH(14),
  },
  inputLabel: {
    fontSize: scaleSizeW(14),
    width: scaleSizeW(80),
  },
  textInput: {
    flex: 1,
    height: scaleSizeH(44),
    borderRadius: 4,
    paddingHorizontal: scaleSizeW(12),
    fontSize: scaleSizeW(14),
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: scaleSizeH(14),
  },
  switchLabel: {
    fontSize: scaleSizeW(14),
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

export default ThemeEditor
