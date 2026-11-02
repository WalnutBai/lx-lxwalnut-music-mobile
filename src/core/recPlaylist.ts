import { createUserList, overwriteListMusics } from '@/core/list'
import listState from '@/store/list/state'

export const saveSongsAsPlaylist = async (
  id: string,
  name: string,
  songs: LX.Music.MusicInfo[]
): Promise<string | null> => {
  if (!songs.length) return null
  const exists = listState.userList.some((list) => list.id === id)
  if (!exists) {
    await createUserList(listState.userList.length, [
      { id, name, locationUpdateTime: null, origin: 'created' },
    ])
  }
  await overwriteListMusics(id, songs)
  return id
}
