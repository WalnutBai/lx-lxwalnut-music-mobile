export function getFileExtension(quality: LX.Quality, source?: string) {
  // 汽水的音质和容器是绑定的：基础档（128k/320k/全景声/录音室）是 m4a(AAC)，
  // 无损（flac/hires）是 flac，母带是 wav。用 mp3/flac 命名会让标签写入按错误
  // 的解析器打开文件，歌名、歌手、封面、歌词全部写不进去。
  if (source === 'qs') {
    if (quality === 'master') return 'wav'
    if (quality === 'flac' || quality === 'hires' || (quality as string) === 'flac24bit') return 'flac'
    return 'm4a'
  }
  // JOOX：master/atmos/hires/flac 都是真 FLAC，320k/128k 都是 MP3（见 joox/musicDetail.js 的档位表）
  if (source === 'joox') {
    return quality === '320k' || quality === '128k' ? 'mp3' : 'flac'
  }
  switch (quality) {
    case '128k':
    case '320k':
      return 'mp3'
    default:
      return 'flac'
  }
}

const AUDIO_EXTS = ['mp3', 'm4a', 'flac', 'wav', 'ogg', 'aac', 'wma', 'm4b', 'mp4', 'm4s']

/**
 * 只从 URL 里取真实存在的音频扩展名，取不到就返回空串。
 * 下载流程靠它决定要不要改任务的文件名，不能让“猜一个 mp3”覆盖掉按音质算出来的扩展名。
 */
export function extractAudioExtensionFromUrl(url: string) {
  if (!url) return ''
  if (!/^https?:/i.test(url)) return ''
  const match = url.match(/\.([0-9a-z]+)(?=[?#]|$)/i)
  if (match) {
    const ext = match[1].toLowerCase()
    if (AUDIO_EXTS.includes(ext)) {
      if (ext === 'm4s') return ''
      return ext
    }
    return ''
  }
  // B 站 DASH 直链没有扩展名，历史实现按 mp3 处理
  if (url.includes('bilibili') || url.includes('bilivideo')) return 'mp3'
  return ''
}

export function getFileExtensionFromUrl(url: string) {
  const match = url.match(/\.([0-9a-z]+)(?=[?#]|$)/i)
  if (match) {
    const ext = match[1].toLowerCase()
    const audioExts = ['mp3', 'm4a', 'flac', 'wav', 'ogg', 'aac', 'wma', 'm4b', 'mp4', 'm4s']
    const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp']

    if (audioExts.includes(ext)) {
      if (ext === 'm4s') return 'mp3'
      return ext
    }
    if (imageExts.includes(ext)) return ext
    return ext
  }
  if (url.includes('bilibili') || url.includes('bilivideo')) {
    return 'mp3'
  }
  return 'mp3'
}
