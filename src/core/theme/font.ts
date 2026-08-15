import { existsFile, mkdir, privateStorageDirectoryPath, unlink, copyFile } from '@/utils/fs'
import { registerFont, unregisterFont, CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'

/** 主题字体文件目录（与背景图 theme_images/ 同级） */
export const THEME_FONT_DIR = `${privateStorageDirectoryPath}/fonts`

const FONT_EXTENSIONS = ['ttf', 'otf']

/** 校验字体文件扩展名是否受支持 */
export const isSupportedFontFile = (filePath: string): boolean => {
  const ext = filePath.toLowerCase().split('.').pop() || ''
  return FONT_EXTENSIONS.includes(ext)
}

/**
 * 解析主题 extInfo['font-family'] 为本地文件绝对路径（用于读取文件）。
 * 兼容：完整 file:// URI / 纯文件名（旧格式或 zip 内名）
 */
export const resolveLocalFontPath = (val: string | undefined): string => {
  if (!val) return ''
  if (val.startsWith('file://')) return val.slice(7)
  return `${THEME_FONT_DIR}/${val}`
}

/**
 * 应用主题字体：按当前主题的 extInfo['font-family'] 注册/恢复字体。
 * 有字体引用 → 注册该字体（全局 Text 以 CUSTOM_FONT_FAMILY 引用）；
 * 无 → 保持默认字体（不写原生缓存，Text 不引用即走系统默认）。
 */
export const applyThemeFont = async (theme?: LX.Theme | null): Promise<void> => {
  const fontRef = theme?.config?.extInfo?.['font-family']
  if (!fontRef) {
    console.log('[Font] 当前主题无字体引用，使用系统默认字体')
    return
  }
  const fontPath = resolveLocalFontPath(fontRef)
  if (!fontPath || !(await existsFile(fontPath))) {
    console.warn(`[Font] 字体文件不存在，跳过注册: ${fontPath}`)
    return
  }
  try {
    await registerFont(CUSTOM_FONT_FAMILY, fontPath)
    console.log(`[Font] 主题字体已注册: ${CUSTOM_FONT_FAMILY} <- ${fontPath}`)
  } catch (err: any) {
    console.error(`[Font] 主题字体注册失败: ${err?.message || err}`)
  }
}

/**
 * 把用户选择的字体文件拷贝到主题专属目录，返回 extInfo 片段。
 * 文件名带主题 id，保证每个主题的字体文件独立，导出/删除可精确跟随。
 */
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
  // 覆盖写入：同一主题重复导入新字体时先删旧文件
  await unlink(targetPath).catch(() => {})
  await copyFile(srcPath, targetPath)
  const displayName = (srcPath.split('/').pop() || 'custom').replace(/\.[^.]+$/, '')
  return {
    'font-family': `file://${targetPath}`,
    'font-name': displayName,
  }
}

/**
 * 移除主题字体：删除主题专属字体文件。
 * @returns 清空后的 extInfo 片段
 */
export const removeThemeFont = async (
  themeId: string,
): Promise<{ 'font-family': string; 'font-name': string }> => {
  const fileName = `${themeId}_font`
  // 目录里该主题的字体文件（ttf/otf 均尝试）
  for (const ext of FONT_EXTENSIONS) {
    await unlink(`${THEME_FONT_DIR}/${fileName}.${ext}`).catch(() => {})
  }
  return { 'font-family': '', 'font-name': '' }
}
