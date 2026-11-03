import { AppColors, MaterialColors } from './Colors'
import { FontWeights, FontSizes, BorderWidths, BorderRadius } from './Typography'

export { default as Themes } from './themes'
export { AppColors, MaterialColors, FontWeights, FontSizes, BorderWidths, BorderRadius }

/**
 * 暗色蒙版：**暗色模式下常驻**压在壁纸上的那层黑纱
 * （2026-11-03 用户要求删掉主题里的开关，不再读 `enable-dark-mask`）。
 *
 * 三处共用这一个常量 —— 主界面（`components/PageContent`）、侧边栏（`Vertical/DrawerNav`）、
 * 主题编辑器预览（`screens/ThemeEditor`）。各写一份就出现过
 * 「编辑界面有、主界面没有」，补完又反过来变成「主界面有、编辑界面没有」。
 * 另外预览别再用主题的 `c-main-background` 去调透明度 —— 不少主题把它设成
 * `rgba(0,0,0,0)`，叠上去等于没叠。
 */
export const DARK_MASK_COLOR = 'rgba(0,0,0,0.45)'
