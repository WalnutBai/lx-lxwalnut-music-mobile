// RN 运行时默认没有全局 Buffer，而 jpeg-js 的解码路径会用到全局 `Buffer.alloc`。
// 在引入 jpeg-js 之前注入 @craftzdog/react-native-buffer 提供的 Buffer 垫片，
// 避免 "Buffer is not globally defined in this environment" 崩溃。
import { Buffer } from '@craftzdog/react-native-buffer'

const g = globalThis as { Buffer?: unknown }
if (!g.Buffer) g.Buffer = Buffer

export {}
