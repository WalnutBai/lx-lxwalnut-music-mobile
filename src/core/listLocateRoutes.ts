import { getDailyRecCache } from '@/utils/data.ts'
import { toast } from '@/utils/tools.ts'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'
import { registerListOpener } from './listLocator'
import { logLocateInfo } from './listLocateLog'

/*
  Lists whose UI is a pushed screen: when nothing is mounted for the key, the
  detail screen has to be re-created from the key itself (plus the playing song).

  Registration is lazy (`ensureListLocateOpeners`) and triggered on the first locate
  instead of at module load: this module is pulled in through a long import chain
  (`navigation` -> screens -> ...), and a side-effect-only registration could be
  skipped when that chain is evaluated while other modules are still initialising.
*/

const currentComponentId = () =>
  commonState.componentIds[commonState.componentIds.length - 1]?.id

const ONLINE_KEY_SOURCES = ['wy', 'tx', 'kg', 'kw', 'mg', 'bilibili']

let registered = false

export const ensureListLocateOpeners = () => {
  if (registered) return
  registered = true

  registerListOpener(
    (listId) => listId.startsWith('artist_detail_'),
    (listId, musicInfo) => {
      const componentId = currentComponentId()
      if (!componentId) return false
      const artistId = listId.slice('artist_detail_'.length)
      if (!artistId) return false
      const txArtistMid =
        musicInfo.source === 'tx' ? (musicInfo as any)?.artists?.[0]?.mid || '' : ''
      void navigations.pushArtistDetailScreen(componentId, {
        id: artistId,
        mid: txArtistMid || artistId,
        name: musicInfo.singer,
        source: musicInfo.source as string,
        picUrl:
          (musicInfo as any)?.meta?.artistPic ||
          (musicInfo as any)?.picUrl ||
          (txArtistMid
            ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${txArtistMid}.jpg`
            : ''),
      })
      return true
    }
  )

  registerListOpener(
    (listId) => listId.startsWith('album_'),
    (listId, musicInfo) => {
      const componentId = currentComponentId()
      if (!componentId) return false
      const albumId = listId.slice('album_'.length)
      if (!albumId) return false
      const albumMid =
        (musicInfo as any)?.meta?.albumMid || (musicInfo as any)?.albumMid || albumId
      void navigations.pushAlbumDetailScreen(componentId, {
        id: albumId,
        mid: albumMid,
        name: musicInfo.meta?.albumName || '',
        source: musicInfo.source as LX.OnlineSource,
      })
      return true
    }
  )

  /*
    Online playlists (`wy__<id>` / `tx__<id>` / ...): the detail screen may be closed,
    or the app may have restarted while that song was playing, so rebuild it from the
    key. Playlists whose UI is already mounted never reach this path.
  */
  registerListOpener(
    (listId) => ONLINE_KEY_SOURCES.some((source) => listId.startsWith(`${source}__`)),
    (listId, musicInfo) => {
      const componentId = currentComponentId()
      if (!componentId) return false
      const splitAt = listId.indexOf('__')
      if (splitAt < 0) return false
      const source = listId.slice(0, splitAt) as LX.OnlineSource
      const id = listId.slice(splitAt + 2)
      if (!id) return false
      void navigations.pushSonglistDetailScreen(
        componentId,
        {
          id,
          source,
          name: musicInfo.meta?.albumName || '歌单',
          img: musicInfo.meta?.picUrl ?? '',
          desc: '',
        },
        musicInfo as LX.Music.MusicInfoOnline
      )
      return true
    }
  )

  registerListOpener('similar_songs_list', async () => {
    const componentId = currentComponentId()
    if (!componentId) return false
    const cache = await getDailyRecCache()
    const allSimilarSongs = cache?.items.flatMap((item) => item.similarSongs) ?? []
    if (allSimilarSongs.length === 0) {
      toast('找不到相似歌曲列表')
      return false
    }
    const uniqueSongs = Array.from(
      new Map(allSimilarSongs.map((song) => [song.id, song])).values()
    )
    void navigations.pushSimilarSongsScreen(componentId, uniqueSongs)
    return true
  })

  logLocateInfo(
    'opener_registered: artist_detail_* / album_* / <source>__<id> / similar_songs_list'
  )
}
