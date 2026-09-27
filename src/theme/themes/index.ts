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
  copyFile,
  unlink,
  readFileAsBase64,
} from '@/utils/fs'
import { type ImageSourcePropType } from 'react-native'
import { createThemeColors } from './utils'
import { createZip, parseZip, uint8ToBase64, base64ToUint8 } from './zipUtils'
import { resolveLocalFontPath, THEME_FONT_DIR } from '@/core/theme/font'

// 修复主题颜色格式：将 themeColors 重新生成为 hex 格式
const fixThemeColorFormat = (theme: LX.Theme): LX.Theme => {
  try {
    const primary = theme.config?.themeColors?.['c-primary']
    const fontColor = theme.config?.themeColors?.['c-1000']
    if (!primary || !fontColor) return theme
    // 检查是否为 hex 格式（以 # 开头），如果不是则重新生成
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

// 收集一个主题引用的所有本地背景图 URI（亮色+暗色，跳过网络地址）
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
  // 清理被删主题引用的图片文件，防止孤儿文件长期占用存储空间。
  // 先汇总剩余主题仍引用的图片绝对路径，避免误删被其他主题借用的图片。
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
      console.error('THEME_REMOVE event=image_delete_failed path=', path, '| error=', err instanceof Error ? err.message : err)
    }
  }
  // 清理被删主题的专属字体文件（字体按主题 id 命名，每个主题独占，直接删）
  // 若被删主题正是当前激活主题，Theme.tsx 删除前已先 setTheme('green') 切走，
  // 主题切换会经 applyThemeFont 恢复默认字体，无需在此处理
  const removedFontRef = removed?.config?.extInfo?.['font-family']
  const removedFontPath = resolveLocalFontPath(removedFontRef)
  if (removedFontPath) {
    try {
      await unlink(removedFontPath)
      console.log('THEME_REMOVE event=font_deleted path=', removedFontPath)
    } catch (err) {
      console.error('THEME_REMOVE event=font_delete_failed path=', removedFontPath, '| error=', err instanceof Error ? err.message : err)
    }
  }
  console.log('THEME_REMOVE event=finished')
}

// 验证主题对象结构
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

// 从 URI 提取图片扩展名（默认 jpg）
const getImageExt = (uri: string): string => {
  const clean = uri.replace(/^file:\/\//, '').split('?')[0]
  const ext = clean.split('.').pop()?.toLowerCase()
  if (ext && ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return ext === 'jpeg' ? 'jpg' : ext
  return 'jpg'
}

// 将主题中存储的背景图引用解析为本地文件路径（用于读取文件）
// 返回完整 file:// URI，RNFS.readFile 兼容此格式
const resolveLocalImgPath = (val: string): string => {
  if (!val || isUrl(val)) return ''
  if (val.startsWith('file://')) return val
  // 兼容旧数据：纯文件名
  return `file://${privateStorageDirectoryPath}/theme_images/${val}`
}

// 从 zip 文件列表中提取图片到 theme_images 目录，返回完整 file:// URI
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

// 导入主题（支持 zip 压缩包和旧版 json 格式）
export const importThemeFromFile = async (filePath: string): Promise<LX.Theme | null> => {
  try {
    const isZip = filePath.toLowerCase().endsWith('.zip')

    if (isZip) {
      // zip 格式：解压并提取图片
      const base64Data = await readFile(filePath, 'base64')
      const zipFiles = parseZip(base64Data)

      const jsonEntry = zipFiles.find((f) => f.name === 'theme.json')
      if (!jsonEntry) throw new Error('Invalid theme package: missing theme.json')

      const data = JSON.parse(jsonEntry.dataStr)
      const themeData: LX.Theme = Array.isArray(data) ? data[0] : data
      if (!validateTheme(themeData)) throw new Error('Invalid theme format')

      themeData.isCustom = true

      // 生成新ID避免冲突
      if (
        userThemes.some((t) => t.id === themeData.id) ||
        themes.some((t) => t.id === themeData.id)
      ) {
        themeData.id = 'user_theme_' + Date.now()
      }

      // 确保目录存在
      await mkdir(`${privateStorageDirectoryPath}/theme_images`)

      // 提取竖屏图片
      const portraitName = themeData.config.extInfo['bg-image']
      if (portraitName && !isUrl(portraitName)) {
        if (!portraitName.startsWith('file://')) {
          // 内嵌于压缩包，解包落盘
          themeData.config.extInfo['bg-image'] = await extractZipImage(
            zipFiles,
            portraitName,
            themeData.id,
            'portrait'
          )
        }
        // 已是本机 file:// 路径则保留（兼容旧版 / 同设备再导入），不置空
      }

      // 提取横屏图片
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

      // 提取暗色主题图片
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

      // 提取主题字体（zip 内嵌字体文件，随主题一起恢复）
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
            console.error('THEME_IMPORT event=font_unpack_failed action=clear_reference error=', err instanceof Error ? err.message : err)
            delete themeData.config.extInfo['font-family']
            delete themeData.config.extInfo['font-name']
          }
        } else {
          // zip 内无字体文件：清空引用，避免死链
          delete themeData.config.extInfo['font-family']
          delete themeData.config.extInfo['font-name']
        }
      }

      await saveTheme(themeData)
      return themeData
    }

    // 旧版 json 格式（兼容）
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
    // 旧版 json 无内嵌字体资源，清除非 URL 的失效路径（file:// 本机路径保留，兼容同设备再导入）
    if (
      themeData.config.extInfo['font-family'] &&
      !themeData.config.extInfo['font-family'].startsWith('file://')
    ) {
      delete themeData.config.extInfo['font-family']
      delete themeData.config.extInfo['font-name']
    }
    // 暗色主题（旧版 json 格式无内嵌图片资源，仅清理非 URL 的失效路径）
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

// 导出主题（到 zip 压缩包，包含 theme.json + 竖屏图 + 横屏图）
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
  // 深拷贝暗色配置，确保导出文件包含暗色主题及其背景图
  if (theme.darkConfig) {
    exportData.darkConfig = {
      ...theme.darkConfig,
      extInfo: { ...theme.darkConfig.extInfo },
      themeColors: { ...theme.darkConfig.themeColors },
    }
  }

  // ===== 详细导出日志 =====
  console.log('THEME_EXPORT event=start')
  console.log('THEME_EXPORT event=target theme_id=', themeId, '| found=', !!theme, '| name=', theme?.name)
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

  // 将一张背景图读入 zip，带完整日志。field 为目标 extInfo 字段名，zipNameBase 为 zip 内文件名前缀
  const addImageToZip = async (
    label: string,
    uri: string | undefined,
    field: 'bg-image' | 'bg-image-landscape',
    zipNameBase: string,
    targetExtInfo: any
  ): Promise<void> => {
    if (!uri || isUrl(uri)) {
      console.log(`THEME_EXPORT event=asset_skipped label=${label} reason=empty_or_remote uri=`, uri)
      targetExtInfo[field] = ''
      return
    }
    const imgPath = resolveLocalImgPath(uri)
    console.log(`THEME_EXPORT event=asset_resolved label=${label} uri=`, uri, '| local_path=', imgPath)
    if (!imgPath) {
      console.log(`THEME_EXPORT event=asset_cleared label=${label} reason=resolve_empty`)
      targetExtInfo[field] = ''
      return
    }
    // RNFS.readFile 在 Android 上对 file:// 前缀兼容性差，去掉前缀用纯路径读取更稳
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
      console.error(`THEME_EXPORT event=asset_read_failed label=${label} path=${readPath} error=`, err instanceof Error ? err.message : err)
      targetExtInfo[field] = ''
    }
  }

  // 亮色主题（竖屏 + 横屏）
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

  // 暗色主题（竖屏 + 横屏），与亮色对称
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

  // ===== 导出主题字体（随主题备份） =====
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
        // theme.json 内改为 zip 内文件名，导入端据此解包
        exportData.config.extInfo['font-family'] = zipFontName
        console.log(
          `[Theme Export] 字体已加入 zip -> ${zipFontName} | base64 len:`,
          (fontBase64 as string).length
        )
      } catch (err) {
        console.error('THEME_EXPORT event=font_read_failed action=clear_reference error=', err instanceof Error ? err.message : err)
        delete exportData.config.extInfo['font-family']
        delete exportData.config.extInfo['font-name']
      }
    } else {
      console.log('THEME_EXPORT event=font_clear reason=path_unresolved')
      delete exportData.config.extInfo['font-family']
      delete exportData.config.extInfo['font-name']
    }
  }

  // 添加 theme.json
  zipFiles.push({ name: 'theme.json', data: JSON.stringify(exportData, null, 2) })

  // 生成 zip（createZip 接受 string 或 Uint8Array，返回 base64 字符串）
  const zipBase64 = createZip(zipFiles)
  await writeFile(filePath, zipBase64, 'base64')
  console.log('[Theme Export] Done | filePath:', filePath, '| zip base64 len:', zipBase64.length)
}

export type LocalTheme = (typeof themes)[number]
type ColorsKey = keyof LX.Theme['config']['themeColors']
type ExtInfoKey = keyof LX.Theme['config']['extInfo']
const varColorRxp = /^var\((.+)\)$/
// 解析单个背景图字段为 ImageSourcePropType
// 自定义主题：返回完整 URI 字符串（与 CustomBg 一致）；内置主题：返回 require 资源
const resolveBgImage = (
  val: string | undefined,
  isCustom: boolean
): ImageSourcePropType | undefined => {
  if (!val) return undefined
  if (isCustom) {
    if (isUrl(val) || val.startsWith('file://')) return val as any
    // 兼容旧数据：纯文件名，拼接完整路径
    const fullPath = `${privateStorageDirectoryPath}/theme_images/${val}`
    return (fullPath.startsWith('file://') ? fullPath : `file://${fullPath}`) as any
  }
  return BG_IMAGES[val as keyof typeof BG_IMAGES]
}

export const buildActiveThemeColors = (theme: LX.Theme): LX.ActiveTheme => {
  // 安全访问 extInfo，防止数据损坏导致崩溃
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

  const activeTheme: LX.ActiveTheme = {
    id: theme.id,
    name: theme.name,
    isDark: theme.isDark,
    ...theme.config.themeColors,
    ...theme.config.extInfo,
    'c-font': theme.config.themeColors['c-850'],
    'c-font-label': theme.config.themeColors['c-450'],
    'c-primary-font': theme.config.themeColors['c-primary'],
    'c-primary-font-hover': theme.config.themeColors['c-primary-alpha-300'],
    'c-primary-font-active': theme.config.themeColors['c-primary-dark-100-alpha-200'],
    'c-primary-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-primary-background-hover': theme.config.themeColors['c-primary-light-300-alpha-800'],
    'c-primary-background-active': theme.config.themeColors['c-primary-light-100-alpha-800'],
    'c-primary-input-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-button-font': theme.config.themeColors['c-primary-alpha-100'],
    'c-button-font-selected': theme.config.themeColors['c-primary-dark-100-alpha-100'],
    'c-button-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-button-background-selected': theme.config.themeColors['c-primary-alpha-600'],
    'c-button-background-hover': theme.config.themeColors['c-primary-light-300-alpha-600'],
    'c-button-background-active': theme.config.themeColors['c-primary-light-100-alpha-600'],
    'c-list-header-border-bottom': theme.config.themeColors['c-primary-alpha-900'],
    'c-content-background': theme.config.themeColors['c-primary-light-1000'],
    'c-border-background': theme.config.themeColors['c-primary-light-100-alpha-700'],
    'c-liked': theme.config.extInfo['c-liked']!,
    'bg-image': bgImg,
    'bg-image-landscape': bgImgLandscape,
  }

  if (theme.isDark) {
    activeTheme['c-primary-font-active'] = activeTheme['c-000']
  }

  return activeTheme as const
}

// const copyTheme = (theme: LX.Theme): LX.Theme => {
//   return {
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

  // 系统暗色模式：优先使用用户当前主题（可能带 darkConfig），而非强制切到 black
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
      // 找不到主题，回退到默认
      themeId = 'green'
      theme = themes.find((theme) => theme.id == themeId) as LX.Theme
    }
  }

  // 自动或手动暗色模式激活
  if (isDarkTheme && theme) {
    const userTheme = theme as LX.Theme
    // 优先使用当前主题的暗色变体
    if (userTheme.darkConfig) {
      // ⚠️ 字体是主题级属性（只存于亮色 config.extInfo），暗色模式必须一并带上，
      // 否则 applyThemeFont / Text 读到 (无) 导致字体不生效（亮色设备正常、暗色设备失效）。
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
    // 没有 darkConfig 的预设主题：回退到 black
    if (!userTheme.isCustom) {
      const blackTheme = themes.find((t) => t.id == 'black')
      if (blackTheme) return blackTheme as LX.Theme
    }
    // 自定义主题无 darkConfig：保持亮色不变
    return userTheme
  }

  return theme
}
