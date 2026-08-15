const MIDDLE_ID_FILE = /\/(\d{11,})\.(?:mp3|flac|m4a|aac|ogg)(?:$|[?#])/i

export const getMusicUrlIdentityError = (
  source: string,
  copyrightId: string | undefined,
  url: string
): string | null => {
  if (source !== 'mg' || !copyrightId) return null

  const urlResourceId = url.match(MIDDLE_ID_FILE)?.[1]
  if (!urlResourceId || urlResourceId.startsWith(copyrightId)) return null

  return `咪咕URL歌曲不匹配: 期望 ${copyrightId}, 实际 ${urlResourceId}`
}
