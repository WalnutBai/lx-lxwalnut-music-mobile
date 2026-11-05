export const isOneDriveMusicInfo = (
  musicInfo?: LX.Music.MusicInfo | LX.Download.ListItem | null
) => {
  if (!musicInfo) return false
  const info = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  if (info.source !== 'local') return false
  const meta = info.meta as Partial<LX.OneDrive.MusicInfo['meta']> | undefined
  if (!meta) return false
  return meta.oneDrive === true || !!meta.itemId
}
