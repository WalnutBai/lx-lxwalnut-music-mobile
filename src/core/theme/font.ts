import { existsFile, mkdir, privateStorageDirectoryPath, unlink, copyFile } from '@/utils/fs'
import { registerFont, unregisterFont, CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'

export const THEME_FONT_DIR = `${privateStorageDirectoryPath}/fonts`

const FONT_EXTENSIONS = ['ttf', 'otf']

export const isSupportedFontFile = (filePath: string): boolean => {
  const ext = filePath.toLowerCase().split('.').pop() || ''
  return FONT_EXTENSIONS.includes(ext)
}

export const resolveLocalFontPath = (val: string | undefined): string => {
  if (!val) return ''
  if (val.startsWith('file://')) return val.slice(7)
  return `${THEME_FONT_DIR}/${val}`
}

export const applyThemeFont = async (theme?: LX.Theme | null): Promise<void> => {
  const fontRef = theme?.config?.extInfo?.['font-family']
  if (!fontRef) return
  const fontPath = resolveLocalFontPath(fontRef)
  if (!fontPath || !(await existsFile(fontPath))) return
  try {
    await registerFont(CUSTOM_FONT_FAMILY, fontPath)
  } catch (err: any) {
    console.error(`[Font] 主题字体注册失败: ${err?.message || err}`)
  }
}

export const copyFontToTheme = async (
  themeId: string,
  srcPath: string,
): Promise<{ 'font-family': string; 'font-name': string }> => {
  if (!isSupportedFontFile(srcPath)) {
    throw new Error('仅支持 ttf / otf 字体文件')
  }
  if (!(await existsFile(srcPath))) {
    throw new Error('字体文件不存在')
  }
  await mkdir(THEME_FONT_DIR)
  const ext = srcPath.toLowerCase().split('.').pop() || 'ttf'
  const fileName = `${themeId}_font.${ext}`
  const targetPath = `${THEME_FONT_DIR}/${fileName}`
  await unlink(targetPath).catch(() => {})
  await copyFile(srcPath, targetPath)
  const displayName = (srcPath.split('/').pop() || 'custom').replace(/\.[^.]+$/, '')
  return {
    'font-family': `file://${targetPath}`,
    'font-name': displayName,
  }
}

export const removeThemeFont = async (
  themeId: string,
): Promise<{ 'font-family': string; 'font-name': string }> => {
  const fileName = `${themeId}_font`
  for (const ext of FONT_EXTENSIONS) {
    await unlink(`${THEME_FONT_DIR}/${fileName}.${ext}`).catch(() => {})
  }
  return { 'font-family': '', 'font-name': '' }
}
