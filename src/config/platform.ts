export const PLATFORM_LABELS: Record<string, string> = {
  wy: '网易云',
  tx: 'QQ音乐',
  kg: '酷狗',
  kw: '酷我',
  mg: '咪咕',
  qs: '汽水音乐',
  joox: 'JOOX',
  am: 'Apple Music',
  bilibili: '哔哩哔哩',
}

export const getPlatformLabel = (source?: string | null) => {
  if (!source) return ''
  return PLATFORM_LABELS[source] ?? source
}
