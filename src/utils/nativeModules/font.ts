import { NativeModules } from 'react-native'

const { FontModule } = NativeModules

/** 全局自定义字体的固定 fontFamily 名（与原生 FontModule.CUSTOM_FONT_FAMILY 保持一致） */
export const CUSTOM_FONT_FAMILY = 'lx_custom_font'

/** 运行时注册自定义字体；同一 family 重复注册覆盖旧字体 */
export const registerFont = (family: string, filePath: string): Promise<boolean> =>
  FontModule.registerFont(family, filePath)

/** 移除已注册的自定义字体，恢复默认字体 */
export const unregisterFont = (family: string): Promise<boolean> =>
  FontModule.unregisterFont(family)
