export type VoiceCommandType =
  | 'play'
  | 'play_next'
  | 'play_prev'
  | 'stop'
  | 'resume'
  | 'set_volume'
  | 'play_online'
  | 'singer_play'
  | 'unknown'

const PLATFORM_MAP: Record<string, string> = {
  '网易云': 'wy',
  '网易': 'wy',
  'QQ': 'tx',
  '腾讯': 'tx',
  '酷狗': 'kg',
  '酷我': 'kw',
  '咪咕': 'mg',
}
const PLATFORM_PREFIXES = Object.keys(PLATFORM_MAP)

export interface VoiceCommand {
  type: VoiceCommandType
  query: string
  raw: string
  volume?: number
  platform?: string
}

function cleanQuery(text: string): string {
  const prefixes = ['我要听', '我想听', '点歌', '听', '搜']
  let q = text.trim()
  for (const p of prefixes) {
    if (q.startsWith(p)) {
      q = q.slice(p.length).trim()
      break
    }
  }
  q = q.replace(/的/g, '-')
  return q
}

export function parseVoiceCommand(raw: string): VoiceCommand {
  const trimmed = raw.trim()

  let platform = ''
  let text = trimmed

  for (const prefix of PLATFORM_PREFIXES) {
    if (text.startsWith(prefix)) {
      platform = PLATFORM_MAP[prefix]
      text = text.slice(prefix.length).trim()
      break
    }
  }

  if (/^点歌/.test(text)) {
    const after = text.slice(2).trim()
    return { type: 'play', query: cleanQuery(after), raw, platform: platform || undefined }
  }

  if (/^我要听/.test(text)) {
    const after = text.slice(3).trim()
    return { type: 'play', query: cleanQuery(after), raw, platform: platform || undefined }
  }

  if (/^我想听/.test(text)) {
    const after = text.slice(3).trim()
    return { type: 'play', query: cleanQuery(after), raw, platform: platform || undefined }
  }

  if (platform && /^听/.test(text)) {
    const after = text.slice(1).trim()
    return { type: 'play', query: cleanQuery(after), raw, platform }
  }

  if (platform && /^搜/.test(text)) {
    const after = text.slice(1).trim()
    return { type: 'play', query: cleanQuery(after), raw, platform }
  }

  const volumeMatch = text.match(/^音量\s*(\d+)$/)
  if (volumeMatch) {
    return { type: 'set_volume', query: '', raw, volume: parseInt(volumeMatch[1], 10) }
  }

  return { type: 'unknown', query: '', raw }
}
