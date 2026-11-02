import { Alert } from 'react-native'
import Clipboard from '@react-native-clipboard/clipboard'
import { existsFile } from './fs'

export const getLocalFilePath = async (musicInfo: LX.Music.MusicInfoLocal): Promise<string> => {
  if (await existsFile(musicInfo.meta.filePath)) return musicInfo.meta.filePath
  return /\/\d+$/.test(musicInfo.meta.filePath) ? musicInfo.meta.filePath : ''
}


const SOURCE_LABELS: Record<string, string> = {
  wy: '网易云音乐',
  tx: 'QQ音乐',
  kg: '酷狗音乐',
  kw: '酷我音乐',
  mg: '咪咕音乐',
  bilibili: '哔哩哔哩',
  local: '本地',
}

const getUniqueIdLabel = (source: string): string => {
  switch (source) {
    case 'tx':
      return 'mid'
    case 'wy':
      return 'id'
    case 'kg':
      return 'Audoid_FileHash'
    case 'kw':
      return 'MUSICRID'
    case 'mg':
      return 'copyrightId'
    case 'bilibili':
      return 'bvid'
    case 'local':
      return 'filePath'
    default:
      return 'id'
  }
}

const getUniqueIdValue = (musicInfo: LX.Music.MusicInfo): string => {
  const m = musicInfo as any
  const src = String(m.source || 'local')
  switch (src) {
    case 'tx':
      return String(m.songmid || m.id || '')
    case 'wy':
      return String(m.id || m.songmid || '')
    case 'kg': {
      const audoid = m.songmid || m.songId || ''
      const hash = m.hash || m.meta?.hash || ''
      return hash ? `${audoid}_${hash}` : String(audoid)
    }
    case 'kw':
      return String(m.songmid || '')
    case 'mg':
      return String(m.copyrightId || m.songmid || '')
    case 'bilibili':
      return String(m._bilibiliData?.bvid || m._bilibiliData?.aid || m.songmid || '')
    case 'local':
      return String(m.meta?.filePath || m.id || '')
    default:
      return String(m.id || m.songmid || '')
  }
}

const getIdentityMessage = (musicInfo: LX.Music.MusicInfo): string => {
  const m = musicInfo as any
  const src = String(m.source || 'local')
  const srcLabel = SOURCE_LABELS[src] || src
  const idLabel = getUniqueIdLabel(src)
  const idValue = getUniqueIdValue(musicInfo)
  return [
    `来源: ${srcLabel}`,
    `歌曲: ${m.name || ''}`,
    `${idLabel}: ${idValue || '(无)'}`,
  ].join('\n')
}

export const showPlaybackIdentity = (musicInfo: LX.Music.MusicInfo) => {
  if (!musicInfo) return
  const message = getIdentityMessage(musicInfo)

  Alert.alert('播放标识', message, [
    {
      text: '复制',
      onPress: () => {
        Clipboard.setString(message)
      },
    },
    { text: '好的' },
  ])
}
