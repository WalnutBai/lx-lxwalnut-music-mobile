import { getUserTheme, saveUserTheme } from '@/utils/data'
import themes from '@/theme/themes/themes'
import settingState from '@/store/setting/state'
import themeState from '@/store/theme/state'
import { isUrl } from '@/utils'
import {
  privateStorageDirectoryPath,
  readFile,
  writeFile,
  mkdir,
  unlink,
  readFileAsBase64,
} from '@/utils/fs'
import { type ImageSourcePropType } from 'react-native'
import { createThemeColors } from './utils'
import { createZip, parseZip, uint8ToBase64, base64ToUint8 } from './zipUtils'
import { resolveLocalFontPath } from '@/core/theme/font'

const fixThemeColorFormat = (theme: LX.Theme): LX.Theme => {
  try {
    const primary = theme.config?.themeColors?.['c-primary']
    const fontColor = theme.config?.themeColors?.['c-1000']
    if (!primary || !fontColor) return theme
    if (!primary.startsWith('#')) {
      theme.config.themeColors = createThemeColors(primary, fontColor, theme.isDark)
      console.log('[Theme] Fixed theme color format for', theme.id)
    }
  } catch (err) {
    console.error('[Theme] fixThemeColorFormat error:', err instanceof Error ? err.message : err)
  }
  return theme
}

export const BG_IMAGES = {
  'china_ink.jpg': require('./images/china_ink.jpg') as ImageSourcePropType,
  'jqbg.jpg': require('./images/jqbg.jpg') as ImageSourcePropType,
  'landingMoon.png': require('./images/landingMoon2.png') as ImageSourcePropType,
  'myzcbg.jpg': require('./images/myzcbg.jpg') as ImageSourcePropType,
  'xnkl.png': require('./images/xnkl.png') as ImageSourcePropType,
} as const

let userThemes: LX.Theme[]
export const getAllThemes = async () => {
  userThemes ??= await getUserTheme()
  return {
    themes,
    userThemes,
    dataPath: privateStorageDirectoryPath + '/theme_images',
  }
}

export const saveTheme = async (theme: LX.Theme) => {
  fixThemeColorFormat(theme)
  const targetTheme = userThemes.find((t) => t.id === theme.id)
  if (targetTheme) Object.assign(targetTheme, theme)
  else userThemes.push(theme)
  await saveUserTheme(userThemes)
  global.app_event.webdavSyncChanged('themes')
}

const collectThemeImageUris = (theme: LX.Theme): string[] => {
  const uris: string[] = []
  const pushIfLocal = (val: unknown) => {
    if (typeof val === 'string' && val && !isUrl(val)) uris.push(val)
  }
  const conf = theme.config
  if (conf?.extInfo) {
    pushIfLocal(conf.extInfo['bg-image'])
    pushIfLocal(conf.extInfo['bg-image-landscape'])
  }
  if (theme.darkConfig?.extInfo) {
    pushIfLocal(theme.darkConfig.extInfo['bg-image'])
    pushIfLocal(theme.darkConfig.extInfo['bg-image-landscape'])
  }
  return uris
}

export const removeTheme = async (id: string) => {
  const index = userThemes.findIndex((t) => t.id === id)
  if (index < 0) {
    console.log('THEME_REMOVE event=skipped reason=theme_not_found id=', id)
    return
  }
  const [removed] = userThemes.splice(index, 1)
  console.log('THEME_REMOVE event=start')
  console.log('THEME_REMOVE event=target id=', id, '| name=', removed?.name)
  console.log('THEME_REMOVE event=referenced_images uris=', collectThemeImageUris(removed))
  await saveUserTheme(userThemes)
  global.app_event.webdavSyncChanged('themes')
  const stillUsed = new Set<string>()
  for (const t of userThemes) {
    for (const uri of collectThemeImageUris(t)) {
      const p = resolveLocalImgPath(uri).replace(/^file:\/\//, '')
      if (p) stillUsed.add(p)
    }
  }
  console.log('THEME_REMOVE event=still_used_images paths=', [...stillUsed])
  const uris = collectThemeImageUris(removed)
  console.log('THEME_REMOVE event=pending_cleanup_images count=', uris.length)
  for (const uri of uris) {
    const path = resolveLocalImgPath(uri).replace(/^file:\/\//, '')
    if (!path) {
      console.log('THEME_REMOVE event=image_cleanup_skipped reason=path_unresolved uri=', uri)
      continue
    }
    if (stillUsed.has(path)) {
      console.log('THEME_REMOVE event=image_cleanup_skipped reason=still_referenced path=', path)
      continue
    }
    try {
      await unlink(path)
      console.log('THEME_REMOVE event=image_deleted path=', path)
    } catch (err) {
      console.error(
        'THEME_REMOVE event=image_delete_failed path=',
        path,
        '| error=',
        err instanceof Error ? err.message : err
      )
    }
  }
  const removedFontRef = removed?.config?.extInfo?.['font-family']
  const removedFontPath = resolveLocalFontPath(removedFontRef)
  if (removedFontPath) {
    try {
      await unlink(removedFontPath)
      console.log('THEME_REMOVE event=font_deleted path=', removedFontPath)
    } catch (err) {
      console.error(
        'THEME_REMOVE event=font_delete_failed path=',
        removedFontPath,
        '| error=',
        err instanceof Error ? err.message : err
      )
    }
  }
  console.log('THEME_REMOVE event=finished')
}

const validateTheme = (data: any): data is LX.Theme => {
  if (!data || typeof data !== 'object') return false
  if (typeof data.id !== 'string' || typeof data.name !== 'string') return false
  if (typeof data.isDark !== 'boolean') return false
  if (!data.config || typeof data.config !== 'object') return false
  if (!data.config.themeColors || typeof data.config.themeColors !== 'object') return false
  if (!data.config.extInfo || typeof data.config.extInfo !== 'object') return false
  if (!data.config.themeColors['c-primary']) return false
  if (!data.config.extInfo['c-app-background']) return false
  if (!data.config.extInfo['c-main-background']) return false
  return true
}

const getImageExt = (uri: string): string => {
  const clean = uri.replace(/^file:\/\//, '').split('?')[0]
  const ext = clean.split('.').pop()?.toLowerCase()
  if (ext && ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return ext === 'jpeg' ? 'jpg' : ext
  return 'jpg'
}

const resolveLocalImgPath = (val: string): string => {
  if (!val || isUrl(val)) return ''
  if (val.startsWith('file://')) return val
  return `file://${privateStorageDirectoryPath}/theme_images/${val}`
}

const extractZipImage = async (
  zipFiles: { name: string; data: Uint8Array; dataStr: string }[],
  zipName: string,
  themeId: string,
  orient: 'portrait' | 'landscape'
): Promise<string> => {
  const entry = zipFiles.find((f) => f.name === zipName)
  if (!entry) return ''
  const imgBase64 = uint8ToBase64(entry.data)
  const ext = getImageExt(zipName)
  const fileName = `${themeId}_${orient}_${Date.now()}.${ext}`
  const imgPath = `${privateStorageDirectoryPath}/theme_images/${fileName}`
  await writeFile(imgPath, imgBase64, 'base64')
  return `file://${imgPath}`
}

/*
  2026-11-03：`applyDarkMaskDefault`（导入主题时自动写 `enable-dark-mask='true'`）已删除。
  暗色蒙版改成**暗色模式常驻**，不再读主题里的这个键，写它只会让人误以为还有开关。
*/

export const importThemeFromFile = async (filePath: string): Promise<LX.Theme | null> => {
  try {
    const isZip = filePath.toLowerCase().endsWith('.zip')

    if (isZip) {
      const base64Data = await readFile(filePath, 'base64')
      const zipFiles = parseZip(base64Data)

      const jsonEntry = zipFiles.find((f) => f.name === 'theme.json')
      if (!jsonEntry) throw new Error('Invalid theme package: missing theme.json')

      const data = JSON.parse(jsonEntry.dataStr)
      const themeData: LX.Theme = Array.isArray(data) ? data[0] : data
      if (!validateTheme(themeData)) throw new Error('Invalid theme format')

      themeData.isCustom = true

      if (
        userThemes.some((t) => t.id === themeData.id) ||
        themes.some((t) => t.id === themeData.id)
      ) {
        themeData.id = 'user_theme_' + Date.now()
      }

      await mkdir(`${privateStorageDirectoryPath}/theme_images`)

      const portraitName = themeData.config.extInfo['bg-image']
      if (portraitName && !isUrl(portraitName)) {
        if (!portraitName.startsWith('file://')) {
          themeData.config.extInfo['bg-image'] = await extractZipImage(
            zipFiles,
            portraitName,
            themeData.id,
            'portrait'
          )
        }
      }

      const landscapeName = themeData.config.extInfo['bg-image-landscape']
      if (landscapeName && !isUrl(landscapeName)) {
        if (!landscapeName.startsWith('file://')) {
          themeData.config.extInfo['bg-image-landscape'] = await extractZipImage(
            zipFiles,
            landscapeName,
            themeData.id,
            'landscape'
          )
        }
      }

      if (themeData.darkConfig) {
        const dPortrait = themeData.darkConfig.extInfo['bg-image']
        if (dPortrait && !isUrl(dPortrait)) {
          if (!dPortrait.startsWith('file://')) {
            themeData.darkConfig.extInfo['bg-image'] = await extractZipImage(
              zipFiles,
              dPortrait,
              themeData.id,
              'portrait'
            )
          }
        }
        const dLandscape = themeData.darkConfig.extInfo['bg-image-landscape']
        if (dLandscape && !isUrl(dLandscape)) {
          if (!dLandscape.startsWith('file://')) {
            themeData.darkConfig.extInfo['bg-image-landscape'] = await extractZipImage(
              zipFiles,
              dLandscape,
              themeData.id,
              'landscape'
            )
          }
        }
      }

      const fontName = themeData.config.extInfo['font-family']
      if (fontName && !fontName.startsWith('file://')) {
        const fontEntry = zipFiles.find((f) => f.name === fontName)
        if (fontEntry) {
          try {
            await mkdir(`${privateStorageDirectoryPath}/fonts`)
            const fontBase64 = uint8ToBase64(fontEntry.data)
            const fontExt = fontName.split('.').pop()?.toLowerCase() || 'ttf'
            const fontFileName = `${themeData.id}_font.${fontExt}`
            const fontPath = `${privateStorageDirectoryPath}/fonts/${fontFileName}`
            await writeFile(fontPath, fontBase64, 'base64')
            themeData.config.extInfo['font-family'] = `file://${fontPath}`
          } catch (err) {
            console.error(
              'THEME_IMPORT event=font_unpack_failed action=clear_reference error=',
              err instanceof Error ? err.message : err
            )
            delete themeData.config.extInfo['font-family']
            delete themeData.config.extInfo['font-name']
          }
        } else {
          delete themeData.config.extInfo['font-family']
          delete themeData.config.extInfo['font-name']
        }
      }

      await saveTheme(themeData)
      return themeData
    }

    const content = await readFile(filePath)
    const data = JSON.parse(content)
    const themeData: LX.Theme = Array.isArray(data) ? data[0] : data
    if (!validateTheme(themeData)) throw new Error('Invalid theme format')
    themeData.isCustom = true
    if (themeData.config.extInfo['bg-image'] && !isUrl(themeData.config.extInfo['bg-image'])) {
      themeData.config.extInfo['bg-image'] = ''
    }
    if (
      themeData.config.extInfo['bg-image-landscape'] &&
      !isUrl(themeData.config.extInfo['bg-image-landscape'])
    ) {
      themeData.config.extInfo['bg-image-landscape'] = ''
    }
    if (
      themeData.config.extInfo['font-family'] &&
      !themeData.config.extInfo['font-family'].startsWith('file://')
    ) {
      delete themeData.config.extInfo['font-family']
      delete themeData.config.extInfo['font-name']
    }
    if (themeData.darkConfig) {
      if (
        themeData.darkConfig.extInfo['bg-image'] &&
        !isUrl(themeData.darkConfig.extInfo['bg-image'])
      ) {
        themeData.darkConfig.extInfo['bg-image'] = ''
      }
      if (
        themeData.darkConfig.extInfo['bg-image-landscape'] &&
        !isUrl(themeData.darkConfig.extInfo['bg-image-landscape'])
      ) {
        themeData.darkConfig.extInfo['bg-image-landscape'] = ''
      }
    }
    if (
      userThemes.some((t) => t.id === themeData.id) ||
      themes.some((t) => t.id === themeData.id)
    ) {
      themeData.id = 'user_theme_' + Date.now()
    }
    await saveTheme(themeData)
    return themeData
  } catch (err) {
    console.error('Import theme failed:', err instanceof Error ? err.message : err)
    throw err
  }
}

export const exportThemeToFile = async (themeId: string, filePath: string): Promise<void> => {
  const theme = userThemes.find((t) => t.id === themeId)
  if (!theme) throw new Error('Theme not found')

  const exportData: LX.Theme = {
    ...theme,
    config: {
      ...theme.config,
      extInfo: { ...theme.config.extInfo },
      themeColors: { ...theme.config.themeColors },
    },
  }
  if (theme.darkConfig) {
    exportData.darkConfig = {
      ...theme.darkConfig,
      extInfo: { ...theme.darkConfig.extInfo },
      themeColors: { ...theme.darkConfig.themeColors },
    }
  }

  console.log('THEME_EXPORT event=start')
  console.log(
    'THEME_EXPORT event=target theme_id=',
    themeId,
    '| found=',
    !!theme,
    '| name=',
    theme?.name
  )
  console.log(
    '[Theme Export] 原始背景图引用:',
    JSON.stringify({
      lightPortrait: exportData.config.extInfo['bg-image'],
      lightLandscape: exportData.config.extInfo['bg-image-landscape'],
      darkPortrait: exportData.darkConfig
        ? exportData.darkConfig.extInfo['bg-image']
        : '(无 darkConfig)',
      darkLandscape: exportData.darkConfig
        ? exportData.darkConfig.extInfo['bg-image-landscape']
        : '(无 darkConfig)',
    })
  )

  const zipFiles: { name: string; data: string | Uint8Array }[] = []

  const addImageToZip = async (
    label: string,
    uri: string | undefined,
    field: 'bg-image' | 'bg-image-landscape',
    zipNameBase: string,
    targetExtInfo: any
  ): Promise<void> => {
    if (!uri || isUrl(uri)) {
      console.log(
        `THEME_EXPORT event=asset_skipped label=${label} reason=empty_or_remote uri=`,
        uri
      )
      targetExtInfo[field] = ''
      return
    }
    const imgPath = resolveLocalImgPath(uri)
    console.log(
      `THEME_EXPORT event=asset_resolved label=${label} uri=`,
      uri,
      '| local_path=',
      imgPath
    )
    if (!imgPath) {
      console.log(`THEME_EXPORT event=asset_cleared label=${label} reason=resolve_empty`)
      targetExtInfo[field] = ''
      return
    }
    const readPath = imgPath.startsWith('file://') ? imgPath.slice(7) : imgPath
    console.log(`THEME_EXPORT event=asset_read_path label=${label} path=`, readPath)
    try {
      const imgBase64 = await readFileAsBase64(readPath)
      const len = typeof imgBase64 === 'string' ? imgBase64.length : (imgBase64 as any)?.length
      console.log(`THEME_EXPORT event=asset_read_succeeded label=${label} base64_length=`, len)
      const ext = getImageExt(uri)
      const zipName = `${zipNameBase}.${ext}`
      zipFiles.push({ name: zipName, data: base64ToUint8(imgBase64 as string) })
      targetExtInfo[field] = zipName
      console.log(
        `[Theme Export] ${label} | 已加入 zip -> ${zipName} | zipFiles 当前数量:`,
        zipFiles.length
      )
    } catch (err) {
      console.error(
        `THEME_EXPORT event=asset_read_failed label=${label} path=${readPath} error=`,
        err instanceof Error ? err.message : err
      )
      targetExtInfo[field] = ''
    }
  }

  await addImageToZip(
    '亮色竖屏',
    exportData.config.extInfo['bg-image'],
    'bg-image',
    'portrait',
    exportData.config.extInfo
  )
  await addImageToZip(
    '亮色横屏',
    exportData.config.extInfo['bg-image-landscape'],
    'bg-image-landscape',
    'landscape',
    exportData.config.extInfo
  )

  if (exportData.darkConfig) {
    await addImageToZip(
      '暗色竖屏',
      exportData.darkConfig.extInfo['bg-image'],
      'bg-image',
      'portrait_dark',
      exportData.darkConfig.extInfo
    )
    await addImageToZip(
      '暗色横屏',
      exportData.darkConfig.extInfo['bg-image-landscape'],
      'bg-image-landscape',
      'landscape_dark',
      exportData.darkConfig.extInfo
    )
  }

  console.log(
    '[Theme Export] 图片收集完成 | zipFiles:',
    zipFiles.map((f) => ({ name: f.name, bytes: (f.data as Uint8Array).length }))
  )

  const fontRef = exportData.config.extInfo['font-family']
  if (fontRef) {
    const fontPath = resolveLocalFontPath(fontRef)
    console.log('THEME_EXPORT event=font_reference ref=', fontRef, '| path=', fontPath)
    if (fontPath) {
      try {
        const fontBase64 = await readFileAsBase64(fontPath)
        const fontExt = (fontRef.split('.').pop() || 'ttf').toLowerCase()
        const zipFontName = `font.${fontExt}`
        zipFiles.push({ name: zipFontName, data: base64ToUint8(fontBase64 as string) })
        exportData.config.extInfo['font-family'] = zipFontName
        console.log(
          `[Theme Export] 字体已加入 zip -> ${zipFontName} | base64 len:`,
          (fontBase64 as string).length
        )
      } catch (err) {
        console.error(
          'THEME_EXPORT event=font_read_failed action=clear_reference error=',
          err instanceof Error ? err.message : err
        )
        delete exportData.config.extInfo['font-family']
        delete exportData.config.extInfo['font-name']
      }
    } else {
      console.log('THEME_EXPORT event=font_clear reason=path_unresolved')
      delete exportData.config.extInfo['font-family']
      delete exportData.config.extInfo['font-name']
    }
  }

  zipFiles.push({ name: 'theme.json', data: JSON.stringify(exportData, null, 2) })

  const zipBase64 = createZip(zipFiles)
  await writeFile(filePath, zipBase64, 'base64')
  console.log('[Theme Export] Done | filePath:', filePath, '| zip base64 len:', zipBase64.length)
}

export type LocalTheme = (typeof themes)[number]
type ColorsKey = keyof LX.Theme['config']['themeColors']
type ExtInfoKey = keyof LX.Theme['config']['extInfo']
const varColorRxp = /^var\((.+)\)$/
const resolveBgImage = (
  val: string | undefined,
  isCustom: boolean
): ImageSourcePropType | undefined => {
  if (!val) return undefined
  if (isCustom) {
    if (isUrl(val) || val.startsWith('file://')) return val as any
    const fullPath = `${privateStorageDirectoryPath}/theme_images/${val}`
    return (fullPath.startsWith('file://') ? fullPath : `file://${fullPath}`) as any
  }
  return BG_IMAGES[val as keyof typeof BG_IMAGES]
}

export const buildActiveThemeColors = (theme: LX.Theme): LX.ActiveTheme => {
  const rawExtInfo = (theme.config?.extInfo || {}) as LX.Theme['config']['extInfo']
  const bgImg = resolveBgImage(rawExtInfo['bg-image'], theme.isCustom)
  const bgImgLandscape = resolveBgImage(rawExtInfo['bg-image-landscape'], theme.isCustom)

  theme.config.extInfo = { ...rawExtInfo }

  for (const [k, v] of Object.entries(theme.config.extInfo) as Array<
    [ExtInfoKey, LX.Theme['config']['extInfo'][ExtInfoKey]]
  >) {
    if (typeof v !== 'string' || !v.startsWith('var(')) continue
    theme.config.extInfo[k] = theme.config.themeColors[v.replace(varColorRxp, '$1') as ColorsKey]
  }

  const contentBackground =
    (theme.config.extInfo['c-content-background'] as string | undefined) ||
    theme.config.themeColors['c-primary-light-1000']
  const isOpaqueColor = (color: string): boolean => {
    const c = (color || '').trim()
    if (!c) return false
    if (c.startsWith('rgba')) {
      const m = /,\s*([\d.]+)\s*\)$/.exec(c)
      return m ? parseFloat(m[1]) >= 1 : false
    }
    if (c.startsWith('#')) return c.length === 7
    return true
  }
  const appBackground =
    (theme.config.extInfo['c-app-background'] as string | undefined) ||
    theme.config.themeColors['c-primary-light-1000']
  const inputBackground =
    (theme.config.extInfo['c-input-background'] as string | undefined) ||
    theme.config.themeColors['c-primary-light-400-alpha-700']

  const toRgb = (color: string): [number, number, number] => {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())
    if (hex) {
      const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1]
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
    }
    const rgb = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(color)
    if (rgb) return [Math.round(+rgb[1]), Math.round(+rgb[2]), Math.round(+rgb[3])]
    return theme.isDark ? [0, 0, 0] : [255, 255, 255]
  }
  const mixToSolid = (base: string, p: number) => {
    const [r, g, b] = toRgb(base)
    const t = theme.isDark ? 255 : 0
    const mix = (c: number) => Math.round(c * (1 - p) + t * p)
    return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`
  }
  const parseRgba = (color: string): [number, number, number, number] | null => {
    const c = (color || '').trim()
    let m = /^#([0-9a-f]{8})$/i.exec(c)
    if (m) {
      const h = m[1]
      return [
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
        parseInt(h.slice(6, 8), 16) / 255,
      ]
    }
    m = /^#([0-9a-f]{6})$/i.exec(c)
    if (m) {
      const h = m[1]
      return [
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
        1,
      ]
    }
    m = /^#([0-9a-f]{3})$/i.exec(c)
    if (m) {
      const h = m[1].replace(/./g, (x) => x + x)
      return [
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
        1,
      ]
    }
    m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i.exec(c)
    if (m) {
      return [
        Math.round(+m[1]),
        Math.round(+m[2]),
        Math.round(+m[3]),
        m[4] === undefined ? 1 : Math.min(1, +m[4]),
      ]
    }
    return null
  }
  const flattenToOpaque = (color: string, base = '#000000'): string => {
    const top = parseRgba(color)
    if (!top) return base
    if (top[3] >= 1) return `rgb(${top[0]}, ${top[1]}, ${top[2]})`
    const under = parseRgba(base) ?? [0, 0, 0, 1]
    const mix = (i: 0 | 1 | 2) => Math.round(top[i] * top[3] + under[i] * (1 - top[3]))
    return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`
  }
  const surfaceColor = (extKey: ExtInfoKey, mixRatio: number) => {
    const custom = theme.config.extInfo[extKey] as string | undefined
    if (typeof custom === 'string' && custom) return custom
    return mixToSolid(contentBackground, mixRatio)
  }
  const toNum = (raw: string | undefined, fallback: number): number => {
    const n = Number(raw)
    return Number.isFinite(n) ? n : fallback
  }
  /**
   * 读「模糊度 / 透明度」：**当前配置 → 另一份配置 → 默认值**。
   *
   * ⚠️ 2026-11-03 用户：「编辑主题里拖完滑杆，返回后没效果」。
   * 主题有亮/暗两份配置，而这两个值不分亮暗。编辑器默认写「亮色」，
   * 而 App 当时跑在「暗色」——只读当前那份就等于没设。这里两份都认。
   */
  const readBgNum = (key: 'bg-blur' | 'bg-opacity', fallback: number): number => {
    const pick = (raw: string | undefined): number | null => {
      if (raw == null || raw === '') return null
      const n = Number(raw)
      return Number.isFinite(n) ? n : null
    }
    const current = pick(theme.config.extInfo[key])
    if (current != null) return current
    const other = pick(theme.darkConfig?.extInfo?.[key])
    if (other != null) return other
    return fallback
  }
  const surfaceBase = surfaceColor('c-surface', theme.isDark ? 0.06 : 0.04)
  const surfaceElevated = surfaceColor('c-surface-elevated', theme.isDark ? 0.1 : 0.07)
  const flattenBaseOf = (color: string): string => {
    const c = parseRgba(color)
    if (!c) return theme.isDark ? '#000000' : '#ffffff'
    const luma = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
    return luma < 128 ? '#000000' : '#ffffff'
  }
  /*
    ⚠️ 2026-11-02 回滚（用户：「你把我的整个背景变成全黑了，立刻恢复」）。
    这里一度改成「压实成不透明色」——而自定义背景主题的页面底是 `#0000001F`，
    压到黑上就是**纯黑**：整个页面栈（12% 黑）叠在纯黑上，壁纸也被压掉，全局发黑。
    恢复原口径：应用底不透明才用它，否则沿用内容底色（半透明，让下层的窗口/图参与合成）。
  */
  const rootBackground = isOpaqueColor(appBackground) ? appBackground : contentBackground
  /*
    ⚠️ 2026-11-02 最终修正：`c-backdrop` 太透时**抬到不透明度下限**。

    老主题（在「弹窗浮层背景色」这一格出现之前创建的）没有这个键，于是落到
    `contentBackground` —— 壁纸主题下那是 `#0000001F`（**12% 黑**）。
    把 12% 黑铺在播放列表 / 更多菜单 / 所有弹层上，等于**完全透明**：
    底下的页面整块透上来（用户截图：设置页的「小爱协同播放」「自动换歌速度」全在播放列表里）；
    而他之前看到的「纯黑」是另一版（压实过），两个极端都是错的。

    规则：
      · alpha >= 0.5 → 用主题自己的值；
      · alpha < 0.5  → 同色相加 alpha 到 **0.62**（= 上游 `customBackgroundSurfaceColors.backdrop`）。
  */
  const rawBackdrop =
    (theme.config.extInfo['c-backdrop'] as string | undefined) || contentBackground
  const backdropColor = (() => {
    const c = parseRgba(rawBackdrop)
    if (!c) return rawBackdrop
    if (c[3] >= 0.5) return rawBackdrop
    return `rgba(${c[0]}, ${c[1]}, ${c[2]}, 0.62)`
  })()
  /*
    ⚠️ 2026-11-03 「搜索类型下拉把列表透上来了，字全叠在一起」。
    `c-backdrop` 在自定义背景主题下只有 62%（上游也是），当作**菜单底**时
    底下的榜单/搜索列表会整块透上来 —— 上游那种 backdrop 是铺在"被遮罩的页面"上，
    我们这里是浮在**可读内容**上的下拉菜单，半透明就会串字。

    规则：浮层底保留主题色相，但**把 alpha 抬到 0.88 以上**（足够挡住底下内容，
    仍能透出极淡的背景氛围）。想更实就在主题里把「弹窗浮层背景色」的 alpha 调高。
  */
  const popupBackground = (() => {
    const c = parseRgba(backdropColor)
    if (!c) return backdropColor
    const alpha = Math.max(c[3], 0.88)
    return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`
  })()
  const pageBase = flattenToOpaque(
    contentBackground,
    flattenToOpaque(rootBackground, flattenBaseOf(rootBackground))
  )
  /*
    ⚠️ 2026-11-03 用户：「我的页面的卡片和侧栏的矩形不是一个效果」。
    侧栏卡片是 `surface.surface`（40% 黑的玻璃纱）。玻璃纱是**半透明**，最终颜色取决于
    它压在什么东西上：侧栏底下是 `c-root-background`（实色深底），我的页面底下是
    「壁纸 83%」，亮一档 → 同一块 40% 黑，在侧栏看起来更暗、在“我的”看起来更浅。
    所以「同一套参数」并不等于「同一个观感」。

    这里多算一个**不透明卡面** `c-card`（玻璃纱压到页面底上），所有卡片统一用它，
    无论底下是壁纸还是实色底，卡片颜色都一样。
  */
  const cardFace = flattenToOpaque(surfaceBase, pageBase)

  const srgbToLinear = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  const relativeLuminance = ([r, g, b]: [number, number, number]) =>
    0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b)
  const onPrimary =
    relativeLuminance(toRgb(theme.config.themeColors['c-primary'])) > 0.3 ? '#1b1a18' : '#ffffff'

  const activeTheme: LX.ActiveTheme = {
    id: theme.id,
    name: theme.name,
    isDark: theme.isDark,
    ...theme.config.themeColors,
    ...theme.config.extInfo,
    'c-font': theme.config.themeColors['c-850'],
    'c-font-label': theme.config.themeColors[theme.isDark ? 'c-450' : 'c-650'],
    'c-on-primary': onPrimary,
    'c-primary-font': theme.config.themeColors['c-primary'],
    'c-primary-font-hover': theme.config.themeColors['c-primary-alpha-300'],
    'c-primary-font-active': theme.config.themeColors['c-primary-dark-100-alpha-200'],
    'c-primary-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-primary-background-hover': theme.config.themeColors['c-primary-light-300-alpha-800'],
    'c-primary-background-active': theme.config.themeColors['c-primary-light-100-alpha-800'],
    'c-primary-input-background': inputBackground,
    'c-button-font': theme.config.themeColors['c-primary-alpha-100'],
    'c-button-font-selected': theme.config.themeColors['c-primary-dark-100-alpha-100'],
    'c-button-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-button-background-selected': theme.config.themeColors['c-primary-alpha-600'],
    'c-button-background-hover': theme.config.themeColors['c-primary-light-300-alpha-600'],
    'c-button-background-active': theme.config.themeColors['c-primary-light-100-alpha-600'],
    'c-list-header-border-bottom': theme.config.themeColors['c-primary-alpha-900'],
    'c-content-background': contentBackground,
    'c-border-background':
      theme.config.extInfo['c-border-background'] ||
      theme.config.themeColors['c-primary-light-100-alpha-700'],
    'c-surface': surfaceBase,
    'c-surface-explicit':
      typeof theme.config.extInfo['c-surface'] === 'string' && theme.config.extInfo['c-surface']
        ? '1'
        : '',
    'c-surface-elevated': surfaceElevated,
    'c-popup-background': popupBackground,
    'c-page-base': pageBase,
    /** 不透明卡面（玻璃纱压到页面底）：卡片统一用它，观感不再随底下是否壁纸变化 */
    'c-card': cardFace,
    'c-surface-border':
      (theme.config.extInfo['c-surface-border'] as string | undefined) ||
      `rgba(${theme.isDark ? '255,255,255' : '25,24,21'},${theme.isDark ? 0.12 : 0.1})`,
    'c-app-bar': (theme.config.extInfo['c-app-bar'] as string | undefined) || 'transparent',
    'c-app-bar-font':
      (theme.config.extInfo['c-app-bar-font'] as string | undefined) ||
      theme.config.themeColors['c-850'],
    'c-music-bar': (theme.config.extInfo['c-music-bar'] as string | undefined) || '',
    'c-music-bar-font': (theme.config.extInfo['c-music-bar-font'] as string | undefined) || '',
    'c-backdrop': backdropColor,
    'c-root-background': rootBackground,
    'c-input-background': inputBackground,
    /*
      ⚠️ 2026-11-03 用户：「预设主题的壁纸糊成一坨」，对照上游是**清晰的**。
      根因：这两个值原来有全局默认（模糊 20 / 透明度 60），而预设主题的 extInfo 里
      根本没有这两项 —— 于是**每个内置主题都被强行套上 20 的模糊**，糊成一片。
      上游的预设主题是「图直接铺、不模糊」。

      现在：**没声明就按"不模糊、不透明"**（0 / 100）。只有主题自己设置过
      （新建主题的种子会写 20 / 60，用户拖过滑杆也会写）才生效 ——
      也就不会再出现"改一个主题、别的主题跟着变糊"。
    */
    'bg-blur': readBgNum('bg-blur', 0),
    'bg-opacity': readBgNum('bg-opacity', 100),
    'c-liked': theme.config.extInfo['c-liked']!,
    'bg-image': bgImg,
    'bg-image-landscape': bgImgLandscape,
  }

  if (theme.isDark) {
    activeTheme['c-primary-font-active'] = activeTheme['c-000']
  }

  return activeTheme as const
}

//     ...theme,
//     config: {
//       ...theme.config,
//       extInfo: { ...theme.config.extInfo },
//       themeColors: { ...theme.config.themeColors },
//     },
//   }
// }
// type IDS = LocalTheme['id']
export const getTheme = async () => {
  // fs.promises.readdir()
  const shouldUseDarkColors = themeState.shouldUseDarkColors
  const isDarkTheme = settingState.setting['common.isAutoTheme']
    ? shouldUseDarkColors
    : settingState.setting['common.isDarkTheme']

  const userThemeId = settingState.setting['theme.id']
  let themeId = userThemeId
  let theme: LocalTheme | LX.Theme | undefined = themes.find((theme) => theme.id == themeId)
  if (!theme) {
    userThemes = await getUserTheme()
    theme = userThemes.find((theme) => theme.id == themeId)
    if (theme) {
      fixThemeColorFormat(theme as LX.Theme)
    }
    if (!theme) {
      themeId = 'green'
      theme = themes.find((theme) => theme.id == themeId) as LX.Theme
    }
  }

  if (isDarkTheme && theme) {
    const userTheme = theme as LX.Theme
    if (userTheme.darkConfig) {
      const lightExtInfo = userTheme.config?.extInfo || {}
      const fontFamily = lightExtInfo['font-family']
      const fontName = lightExtInfo['font-name']
      return {
        ...userTheme,
        isDark: true,
        config: {
          ...userTheme.darkConfig,
          extInfo: {
            ...userTheme.darkConfig.extInfo,
            ...(fontFamily ? { 'font-family': fontFamily } : {}),
            ...(fontName ? { 'font-name': fontName } : {}),
          },
        },
      } as LX.Theme
    }
    if (!userTheme.isCustom) {
      const blackTheme = themes.find((t) => t.id == 'black')
      if (blackTheme) return blackTheme as LX.Theme
    }
    return userTheme
  }

  return theme
}
