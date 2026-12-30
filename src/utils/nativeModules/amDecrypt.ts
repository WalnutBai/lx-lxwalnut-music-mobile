import { NativeModules } from 'react-native'

const { AmDecryptModule } = NativeModules

export const isAmDecryptAvailable =
  typeof AmDecryptModule?.processAmFile === 'function' &&
  typeof AmDecryptModule?.probeAmFile === 'function'

export interface AmProbeResult {
  /** `fmp4`（需解密模板）或 `prog`（wrapper-lite 渐进式文件） */
  kind: 'fmp4' | 'prog' | 'unknown'
  /** aac / alac / ec3 / ... */
  codec: string
}

/**
 * 探测下载文件的容器与编码。
 * 原生返回 `fmp4:aac` / `prog:mp4a` 这样的字符串。
 */
export const probeAmAudio = async (inputPath: string): Promise<AmProbeResult> => {
  if (!isAmDecryptAvailable) {
    throw new Error('当前安装包缺少 AM 解密模块')
  }
  const value = String((await AmDecryptModule.probeAmFile(inputPath)) ?? '')
  const [kind, codec = ''] = value.split(':')
  return {
    kind: kind === 'fmp4' || kind === 'prog' ? kind : 'unknown',
    codec: normalizeCodec(codec),
  }
}

const normalizeCodec = (codec: string): string => {
  switch (codec) {
    case 'mp4a':
    case 'aac':
      return 'aac'
    case 'alac':
      return 'alac'
    case 'ec-3':
    case 'ac-3':
    case 'ec3':
      return 'ec3'
    default:
      return codec
  }
}

/**
 * 处理 AM 音频文件：
 * - fMP4：逐 sample 解密并重封装成可拖动的 m4a
 * - 渐进式 m4p：脱掉 drms/sinf（wrapper-lite 的明文样本）
 * - ALAC（任一来源）：软解码后转成 FLAC
 */
export const processAmAudio = async (
  inputPath: string,
  outputPath: string,
  prefetchJson: string = '',
  songJson: string = ''
): Promise<string> => {
  if (!isAmDecryptAvailable) {
    throw new Error('当前安装包缺少 AM 解密模块')
  }
  await AmDecryptModule.processAmFile(inputPath, outputPath, prefetchJson, songJson)
  return outputPath
}
