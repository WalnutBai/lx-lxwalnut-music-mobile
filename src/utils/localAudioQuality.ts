import { NativeModules } from 'react-native'

interface LocalAudioQualityInfo {
  mime: string
  bitRate: number
  sampleRate: number
  bitDepth: number
  channels: number
}

const AudioQualityModule: {
  readAudioQuality?: (filePath: string) => Promise<LocalAudioQualityInfo | null>
} = (NativeModules as any).AudioQualityModule

/** 探针版本印记：logcat 里没有这行 = 跑的还是旧包（native 改动没编译进去） */
let probeVersionLogged = false

export const readAudioQuality = async (filePath: string): Promise<LocalAudioQualityInfo | null> => {
  if (!AudioQualityModule?.readAudioQuality || !filePath) return null
  if (!probeVersionLogged) {
    probeVersionLogged = true
    console.log('[LOCAL][quality] probe=v4 selfParse=flac/mp3/wav/mp4 mediaExtractor=fallback(only ogg/ape/asf/content)')
  }
  // ⚠️ 2026-11-18 排查用：原生侧崩溃（native abort）会带走整个进程，JS 日志可能来不及落盘，
  // 所以在**调用前**打一行；这条之后如果进程没了，logcat 里这行的 path 就是元凶文件。
  console.log(`[LOCAL][quality] native_call path=${filePath}`)
  try {
    const info = await AudioQualityModule.readAudioQuality(filePath)
    if (!info || (!info.mime && !info.sampleRate && !info.bitRate && !info.channels)) {
      console.log(`[LOCAL][quality] native_empty path=${filePath}`)
      return null
    }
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

const normalizeAudioFormat = (raw: string): string => {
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
  if (is('RAW', 'LPCM', 'PCM')) return 'WAV'
  if (is('OPUS')) return 'OPUS'
  if (is('OGG')) return 'OGG'
  if (is('APE')) return 'APE'
  if (is('AIFF')) return 'AIFF'
  if (is('DSD')) return 'DSD'
  return value || 'AUDIO'
}

const normalizedBitDepth = (input: {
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

interface ClassifyInput {
  mime: string
  bitRate: number
  sampleRate: number
  bitDepth: number
  channels: number
}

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
    return isDolby && input.channels <= 2 ? 'atmos_plus' : 'atmos'
  }
  if (isMq) return 'master'
  if (isHiRes) return 'hires'
  if (isSq) return 'flac'
  if (isKnownLossy) return input.bitRate >= 319_000 ? '320k' : '128k'
  if (input.bitRate >= 319_000) return '320k'
  return '128k'
}
export const detectLocalQuality = async (
  filePath: string,
  fallbackMime?: string
): Promise<LX.Quality | undefined> => {
  const info = await readAudioQuality(filePath)
  if (!info) return undefined
  return classifyLocalQuality({ ...info, mime: info.mime || fallbackMime || '' })
}


export const formatSampleRate = (sampleRate: number): string => {
  if (sampleRate <= 0) return ''
  return sampleRate % 1000 === 0
    ? `${sampleRate / 1000}kHz`
    : `${(sampleRate / 1000).toFixed(1)}kHz`
}

export const formatBitDepth = (bitDepth: number): string => (bitDepth > 0 ? `${bitDepth}bit` : '')

export const formatChannels = (channels: number): string => {
  if (channels <= 0) return ''
  return channels === 1 ? '1ch' : channels === 2 ? '2ch' : `${channels}ch`
}

