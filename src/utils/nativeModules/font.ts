import { NativeModules } from 'react-native'

const { FontModule } = NativeModules

export const CUSTOM_FONT_FAMILY = 'lx_custom_font'

export const registerFont = (family: string, filePath: string): Promise<boolean> =>
  FontModule.registerFont(family, filePath)

export const unregisterFont = (family: string): Promise<boolean> =>
  FontModule.unregisterFont(family)
