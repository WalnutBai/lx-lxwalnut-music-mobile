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
let themeWriteTail: Promise<unknown> = Promise.resolve()
const withThemeMutation = <T>(work: () => Promise<T>): Promise<T> => {
  const next = themeWriteTail.then(work)
  themeWriteTail = next.catch(() => undefined)
  return next
}
export const getAllThemes = () => withThemeMutation(async () => {
  userThemes ??= await getUserTheme()
  return {
    themes,
    userThemes,
    dataPath: privateStorageDirectoryPath + '/theme_images',
  }
})

const saveThemeInternal = async (theme: LX.Theme) => {
  userThemes ??= await getUserTheme()
  fixThemeColorFormat(theme)
  const index = userThemes.findIndex(t => t.id === theme.id)
  const next = [...userThemes]
  if (index >= 0) next[index] = { ...next[index], ...theme }
  else next.push(theme)
  await saveUserTheme(next)
  userThemes = next
  global.app_event.webdavSyncChanged('themes')
}

export const saveTheme = (theme: LX.Theme) => withThemeMutation(() => saveThemeInternal(theme))

// Apply a synchronized registry in the same order as local edits, without
// reporting the restoration itself as a new local change.
export const replaceSyncedThemes = (
  themes: LX.Theme[] | undefined, isCurrent: () => boolean, restoreFiles?: () => Promise<void>,
) => withThemeMutation(async () => {
  if (!isCurrent()) throw new Error('同步内容已变化')
  if (restoreFiles) await restoreFiles()
  if (!isCurrent()) throw new Error('同步内容已变化')
  if (themes !== undefined) {
    await saveUserTheme(themes)
    userThemes = themes
  }
  if (!isCurrent()) throw new Error('同步内容已变化')
})

const isBuiltinBgKey = (val: unknown): boolean => typeof val === 'string' && val in BG_IMAGES

const collectThemeImageUris = (theme: LX.Theme): string[] => {
  const uris: string[] = []
  const pushIfLocal = (val: unknown) => {
    if (typeof val === 'string' && val && !isUrl(val) && !isBuiltinBgKey(val)) uris.push(val)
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

export const removeTheme = (id: string) => withThemeMutation(async () => {
  userThemes ??= await getUserTheme()
  const index = userThemes.findIndex((t) => t.id === id)
  if (index < 0) {
    return
  }
  const removed = userThemes[index]
  const next = userThemes.filter((_, i) => i !== index)
  await saveUserTheme(next)
  userThemes = next
  const stillUsed = new Set<string>()
  for (const t of userThemes) {
    for (const uri of collectThemeImageUris(t)) {
      const p = resolveLocalImgPath(uri).replace(/^file:\/\//, '')
      if (p) stillUsed.add(p)
    }
  }
  const uris = collectThemeImageUris(removed)
  let imagesChanged = false
  for (const uri of uris) {
    const path = resolveLocalImgPath(uri).replace(/^file:\/\//, '')
    if (!path) {
      continue
    }
    if (stillUsed.has(path)) {
      continue
    }
    try {
      await unlink(path)
      imagesChanged = true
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
  global.app_event.webdavSyncChanged('themes')
  if (imagesChanged) global.app_event.webdavSyncChanged('images')
  console.log('THEME_REMOVE event=finished')
})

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

export const importThemeFromFile = (filePath: string): Promise<LX.Theme | null> => withThemeMutation(async () => {
  try {
    userThemes ??= await getUserTheme()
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

      await saveThemeInternal(themeData)
      if (collectThemeImageUris(themeData).length) global.app_event.webdavSyncChanged('images')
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
    await saveThemeInternal(themeData)
    return themeData
  } catch (err) {
    console.error('Import theme failed:', err instanceof Error ? err.message : err)
    throw err
  }
})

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
    if (!uri || isUrl(uri) || isBuiltinBgKey(uri)) {
      console.log(
        `THEME_EXPORT event=asset_skipped label=${label} reason=empty_remote_or_builtin uri=`,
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
  const builtin = BG_IMAGES[val as keyof typeof BG_IMAGES]
  if (builtin) return builtin
  if (isCustom) {
    if (isUrl(val) || val.startsWith('file://')) return val as any
    const fullPath = `${privateStorageDirectoryPath}/theme_images/${val}`
    return (fullPath.startsWith('file://') ? fullPath : `file://${fullPath}`) as any
  }
  return undefined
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
  const isBuiltinTheme = !String(theme.id || '').startsWith('user_theme')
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
  const rootBackground = isOpaqueColor(appBackground) ? appBackground : contentBackground
  const rawBackdrop =
    (theme.config.extInfo['c-backdrop'] as string | undefined) || contentBackground
  const backdropColor = (() => {
    const c = parseRgba(rawBackdrop)
    if (!c) return rawBackdrop
    if (c[3] >= 0.5) return rawBackdrop
    return `rgba(${c[0]}, ${c[1]}, ${c[2]}, 0.62)`
  })()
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
    'bg-blur': readBgNum('bg-blur', isBuiltinTheme ? 30 : 20),
    'bg-opacity': readBgNum('bg-opacity', isBuiltinTheme ? 100 : 60),
    'c-liked': theme.config.extInfo['c-liked']!,
    'bg-image': bgImg,
    'bg-image-landscape': bgImgLandscape,
  }

  if (theme.isDark) {
    activeTheme['c-primary-font-active'] = activeTheme['c-000']
  }

  return activeTheme as const
}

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
    theme = await withThemeMutation(async () => {
      userThemes = await getUserTheme()
      const selected = userThemes.find(theme => theme.id == themeId)
      return selected ? fixThemeColorFormat(selected) : undefined
    })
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
