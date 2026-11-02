import { Buffer } from '@craftzdog/react-native-buffer'

const g = globalThis as { Buffer?: unknown }
if (!g.Buffer) g.Buffer = Buffer

export {}
