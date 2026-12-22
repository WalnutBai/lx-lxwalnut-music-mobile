import playerState from '@/store/player/state'
import { playNext } from '@/core/player/player'

// Skip the playing song immediately once it is marked as disliked
export const skipCurrentIfDisliked = (musicId: string) => {
  const current = playerState.playMusicInfo.musicInfo
  if (!current) return false
  const currentId = 'progress' in current ? current.metadata.musicInfo.id : current.id
  if (currentId !== musicId) return false
  void playNext()
  return true
}
