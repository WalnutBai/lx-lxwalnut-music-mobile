// 本地音频「真实音质」识别 —— 复刻 Halcyon AudioQuality.kt 逻辑
// 原生层（AudioQualityModule，MediaExtractor）读取 { mime, bitRate, sampleRate, bitDepth, channels }，
// 此处完成格式归一化 + 位深启发式 + 档位分类，映射到 lx 的 LX.Quality 音质档位：
//   master(母带) / atmos_plus(2.0全景声) / atmos(全景声) / hires(Hi-Res) / flac(无损) / 320k / 128k
import { NativeModules } from 'react-native'

export interface LocalAudioQualityInfo {
  mime: string
  bitRate: number
  sampleRate: number
  bitDepth: number
  channels: number
}

const AudioQualityModule: {
  readAudioQuality?: (filePath: string) => Promise<LocalAudioQualityInfo | null>
} = (NativeModules as any).AudioQualityModule

/** 调用原生模块读取真实音质参数；模块缺失/读取失败返回 null（扫描容错） */
export const readAudioQuality = async (filePath: string): Promise<LocalAudioQualityInfo | null> => {
  if (!AudioQualityModule?.readAudioQuality || !filePath) return null
  try {
    const info = await AudioQualityModule.readAudioQuality(filePath)
    // 原生读取失败/无音频轨时 resolve 空 map，视为「未检测」而非伪造成可播放档位
    if (!info || (!info.mime && !info.sampleRate && !info.bitRate && !info.channels)) return null
    return {
      mime: info.mime ?? '',
      bitRate: info.bitRate ?? 0,
      sampleRate: info.sampleRate ?? 0,
      bitDepth: info.bitDepth ?? 0,
      channels: info.channels ?? 0,
    }
  } catch {
    return null
  }
}

/** 归一化音频格式：把 mime / 编码类型 / 扩展名统一到标准键（复刻 Halcyon normalizedAudioFormat） */
export const normalizeAudioFormat = (raw: string): string => {
  const value = (raw || '').toUpperCase()
  const is = (...subs: string[]) => subs.some((s) => value.includes(s))
  if (is('EAC3', 'E-AC-3', 'EC-3', 'AUDIO/EAC3')) return 'EC3'
  if (is('AC4', 'AC-4', 'AUDIO/AC4', 'AUDIO/AC-4')) return 'AC4'
  if (is('AC3', 'AC-3', 'AUDIO/AC3')) return 'AC3'
  if (is('ALAC')) return 'ALAC'
  if (is('FLAC')) return 'FLAC'
  if (is('AAC')) return 'AAC'
  if (is('M4A', 'MP4')) return 'M4A'
  if (is('WAV', 'PCM')) return 'WAV'
  // MediaExtractor 对 WAV/RAW PCM（含 FLAC 抽取）常报 audio/raw 且丢失码率/位深字段，
  // 但采样率/位深完整——此处把 raw / LPCM / pcm_s16be 等归一为 WAV，命中无损判定
  if (is('RAW', 'LPCM', 'PCM')) return 'WAV'
  if (is('OPUS')) return 'OPUS'
  if (is('OGG')) return 'OGG'
  if (is('APE')) return 'APE'
  if (is('AIFF')) return 'AIFF'
  if (is('DSD')) return 'DSD'
  return value || 'AUDIO'
}

/** 位深启发式归一化（复刻 Halcyon normalizedBitDepth）：
 * 原生位深缺失时，按「高采样率/高比特率 ⇒ 24bit」推断，供无损格式补全位深 */
export const normalizedBitDepth = (input: {
  mime: string
  bitRate: number
  sampleRate: number
  bitDepth: number
}): number => {
  const fmt = normalizeAudioFormat(input.mime)
  const likelyHiResAlac = fmt === 'ALAC' && input.sampleRate >= 48000 && input.bitRate >= 1_000_000
  if (input.bitDepth > 0) return input.bitDepth < 24 && likelyHiResAlac ? 24 : input.bitDepth
  if (fmt === 'FLAC' || fmt === 'ALAC' || fmt === 'WAV' || fmt === 'APE') {
    return input.sampleRate >= 88200 || input.bitRate >= 1_600_000 ? 24 : 16
  }
  return 0
}

const LOSSLESS_FMTS = new Set(['FLAC', 'WAV', 'APE', 'ALAC'])
const DOLBY_FMTS = new Set(['AC3', 'EC3', 'AC4'])
const LOSSY_FMTS = new Set(['MP3', 'AAC', 'M4A', 'OGG', 'OPUS'])

export interface ClassifyInput {
  mime: string
  bitRate: number
  sampleRate: number
  bitDepth: number
  channels: number
}

/**
 * 把原生读取的真实参数分类为 lx 音质档位（LX.Quality | null）。
 * 完整复刻 Halcyon audioQualitySummary 的判定链后映射到 lx 档位：
 *   全景声(杜比多声道/环绕) → atmos；杜比 2.0 沉浸立体声 → atmos_plus
 *   24bit & >=192kHz → master(母带)；24bit & >=48kHz → hires
 *   无损 & >=44.1kHz & >=16bit → flac
 *   有损按比特率 ≥ 320k → 320k，否则 128k
 */
export const classifyLocalQuality = (input: ClassifyInput): LX.Quality => {
  const fmt = normalizeAudioFormat(input.mime)
  const bitDepth = normalizedBitDepth(input)
  const isDolby = DOLBY_FMTS.has(fmt)
  const isSurround = isDolby || input.channels >= 6
  const isMq = bitDepth >= 24 && input.sampleRate >= 192_000
  const isHiRes = bitDepth >= 24 && input.sampleRate >= 48_000
  const isLossless = LOSSLESS_FMTS.has(fmt)
  const isSq = isLossless && input.sampleRate >= 44_100 && bitDepth >= 16
  const isKnownLossy = LOSSY_FMTS.has(fmt)

  if (isSurround) {
    // 杜比多声道 → atmos；杜比 2.0 沉浸式立体声 → atmos_plus（2.0 全景声）
    return isDolby && input.channels <= 2 ? 'atmos_plus' : 'atmos'
  }
  if (isMq) return 'master'
  if (isHiRes) return 'hires'
  if (isSq) return 'flac'
  if (isKnownLossy) return input.bitRate >= 319_000 ? '320k' : '128k'
  if (input.bitRate >= 319_000) return '320k'
  return '128k'
}

/** 编码格式（用于显示，如 FLAC / MP3 / WAV） */
export const formatOf = (input: { mime: string }): string => {
  const fmt = normalizeAudioFormat(input.mime)
  return fmt === 'AUDIO' ? '' : fmt
}

/** 采样率显示：44100 → 44.1kHz，96000 → 96kHz */
export const formatSampleRate = (sampleRate: number): string => {
  if (sampleRate <= 0) return ''
  return sampleRate % 1000 === 0 ? `${sampleRate / 1000}kHz` : `${(sampleRate / 1000).toFixed(1)}kHz`
}

/** 位深显示：24bit / 16bit（0 时不显示） */
export const formatBitDepth = (bitDepth: number): string => (bitDepth > 0 ? `${bitDepth}bit` : '')

/** 声道显示：1 / 2 / 5.1 / 7.1 ... */
export const formatChannels = (channels: number): string => {
  if (channels <= 0) return ''
  return channels === 1 ? '1ch' : channels === 2 ? '2ch' : `${channels}ch`
}

export const formatBitRate = (bitRate: number): string => {
  if (bitRate <= 0) return ''
  return bitRate >= 1_000_000 ? `${(bitRate / 1_000_000).toFixed(1)} Mbps` : `${Math.round(bitRate / 1000)}kbps`
}