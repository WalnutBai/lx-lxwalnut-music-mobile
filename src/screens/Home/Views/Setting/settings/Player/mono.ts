import { Platform } from 'react-native'

export const AK_MONO = Platform.select({
  android: 'monospace',
  ios: 'Menlo',
  default: 'monospace',
}) as string
