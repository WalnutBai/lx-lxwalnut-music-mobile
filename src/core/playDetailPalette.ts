import { NativeModules } from 'react-native'

/**
 * 播放页封面主色提取（QQ 风格渐变背景）JS 桥接层。
 *
 * 原生 PaletteModule 把封面降采样后量化出主色；这里负责：
 * - 原生模块不存在（未重打包）时返回 null，UI 自动回退到旧的模糊背景；
 * - 按封面 URL 做内存缓存 + 在途去重，换歌往返不重复提取；
 * - 任何失败都不抛出，调用方拿到 null 走回退路径。
 */
export interface PaletteInfo {
  colors: string[]
  average: string
  isDark: boolean
  luminance: number
}

interface PaletteNativeModule {
  extractPalette: (
    picUrl: string,
    headers: Record<string, string>
  ) => Promise<PaletteInfo | undefined>
}

const nativeModule = NativeModules.PaletteModule as PaletteNativeModule | undefined

const MAX_CACHE = 24
const cache = new Map<string, Promise<PaletteInfo | null>>()

export const getPlayDetailPalette = (
  picUrl: string | null,
  headers: Record<string, string> = {}
): Promise<PaletteInfo | null> => {
  if (!picUrl || !nativeModule?.extractPalette) return Promise.resolve(null)
  const cached = cache.get(picUrl)
  if (cached) return cached

  const task = nativeModule
    .extractPalette(picUrl, headers)
    .then((info) =>
      info && Array.isArray(info.colors) && info.colors.length > 0
        ? {
            colors: info.colors,
            average: info.average,
            isDark: info.isDark,
            luminance: info.luminance,
          }
        : null
    )
    .catch(() => null)
  cache.set(picUrl, task)

  // 简单 FIFO 淘汰，避免长听歌会话无限增长
  if (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value
    if (oldest != null) cache.delete(oldest)
  }
  return task
}
