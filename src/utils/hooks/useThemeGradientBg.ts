import { Image, type ImageSourcePropType } from 'react-native'

import { useSettingValue } from '@/store/setting/hook'
import { useSidebarFollowCustomTheme, useTheme } from '@/store/theme/hook'
import useWindowSize from './useWindowSize'

/**
 * 把主题背景字段统一解析成「渐变链要用的 URI 字符串」。
 *
 * 主题背景有两种形态（见 `theme/themes/index.ts` 的 `resolveBgImage`）：
 * - 自定义 / 导入主题：完整的 `file://` 路径或 URL 字符串；
 * - 内置主题：`require()` 出来的资源号（number），必须先经 `resolveAssetSource` 取 uri
 *   （拿到的是 Android 资源名，无 scheme —— RN 的 `ImageSource.computeUri` 会把它按
 *   资源名解析成 `res:///<id>`，与直接 `source={number}` 等价，已核实）。
 *
 * `GradientBackground` 只吃字符串 uri（`source={{ uri }}`），所以这里做一次归一。
 */
export const resolveThemeBgUri = (bg?: ImageSourcePropType | null): string | null => {
  if (!bg) return null
  if (typeof bg === 'number') return Image.resolveAssetSource(bg)?.uri ?? null
  if (typeof bg === 'string') return bg || null
  if (typeof bg === 'object' && 'uri' in bg && typeof bg.uri === 'string') return bg.uri
  return null
}

/**
 * 「主题模糊渐变」的图源 —— 当前主题的背景。
 *
 * 与播放器那条链的关系：播放详情页用的是**当前歌曲封面**，这里用的是**当前主题背景**，
 * 两者走同一条 `GradientBackground` 渲染链（同样的真高斯模糊 + 同样的自上而下渐变蒙版），
 * 只是图源不同。
 *
 * 取值优先级与其它「全局背景面」一致（见 `PageContent` / `DrawerNav` / `MusicActionSheet`）：
 * 用户自定义背景图（`theme.customBgPicPath`）→ 主题自带背景图（按屏幕方向取，缺省互备）。
 *
 * ⚠️ **只对用户自己导入/创建的主题生效**：软件内置的 16 个预设主题一律不出渐变
 * （用户明确要求「系统自带的不要效果」）。判定复用 `useSidebarFollowCustomTheme`
 * —— 与侧边栏「跟随自定义主题」同一口径（用户主题 id 以 `user_theme_` 开头）。
 * 内置主题下本函数恒返回 null，消费点保持原样，背景一层不变。
 *
 * @returns 开关关闭 / 当前是内置主题 / 没有任何背景图时返回 null（此时消费点保持原样，不出渐变层）
 */
export const useThemeGradientBg = (): string | null => {
  const enabled = useSettingValue('theme.gradientBg')
  const isCustomTheme = useSidebarFollowCustomTheme()
  const theme = useTheme()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const { width, height } = useWindowSize()
  const isLandscape = width > height
  const portraitBg = theme['bg-image']
  const landscapeBg = theme['bg-image-landscape']
  const themeBg = isLandscape ? landscapeBg || portraitBg : portraitBg || landscapeBg
  const pic = customBgPicPath || resolveThemeBgUri(themeBg)
  return enabled && isCustomTheme && pic ? pic : null
}
