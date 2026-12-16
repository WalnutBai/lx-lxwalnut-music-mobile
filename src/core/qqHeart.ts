import {
  arePlatformLikesReady,
  commitPlatformLikeWrite,
  ensurePlatformLikes,
  isOwnFavoriteList,
} from '@/core/platformPlaylists'
import {
  capturePlaylistAccount,
  isCurrentPlaylistAccount,
  type PlaylistAccount,
} from '@/core/platformPlaylistSession'
import { publishPlaylistTrackChanges } from '@/core/playlistTrackChanges'
import userState from '@/store/user/state'
import { toast } from '@/utils/tools'
import txApi from '@/utils/musicSdk/tx/user'
import {
  getQQLikedSongKey,
  normalizeQQSongId,
  rememberQQTrackId,
  resolveQQTrack,
  type QQTrackInput,
} from '@/utils/musicSdk/tx/qqTrackIdentity'

const HEART_DEBOUNCE_MS = 500

interface PendingHeart {
  account: PlaylistAccount
  music: LX.Music.MusicInfoOnline
  songId: string
  songMid: string
  confirmed: boolean
  desired: boolean
  ownFavorites: boolean
  timer?: ReturnType<typeof setTimeout>
  busy: boolean
  finish?: (removed?: boolean) => void
}

const pending = new Set<PendingHeart>()

const findPending = (track: QQTrackInput | null | undefined, version: number) => {
  const { songMid } = resolveQQTrack(track)
  const songId = getQQLikedSongKey(track)
  for (const heart of pending) {
    if (heart.account.version !== version) continue
    if (songMid && songMid === heart.songMid) return heart
    if (songId && songId === (heart.songId || getQQLikedSongKey({ songmid: heart.songMid })))
      return heart
  }
}

export const getQQHeartDisplay = (track?: QQTrackInput | null, inOwnFavorites = false) =>
  findPending(track, capturePlaylistAccount('tx').version)?.desired ??
  (inOwnFavorites || userState.tx_liked_song_ids.has(getQQLikedSongKey(track)))

const notify = () => global.state_event.txLikedListChanged()

const schedule = (heart: PendingHeart) => {
  clearTimeout(heart.timer)
  heart.timer = setTimeout(() => {
    heart.timer = undefined
    void flush(heart)
  }, HEART_DEBOUNCE_MS)
}

const flush = async (heart: PendingHeart) => {
  if (heart.busy) return
  heart.busy = true
  const { account, music } = heart
  let finish: PendingHeart['finish']
  let removed: boolean | undefined
  let wrote = false
  let waitingForQuiet = false
  try {
    if (!isCurrentPlaylistAccount(account)) return
    if (heart.desired === heart.confirmed) return
    if (
      !heart.ownFavorites &&
      !arePlatformLikesReady(account) &&
      !(await ensurePlatformLikes(account))
    )
      return
    if (!isCurrentPlaylistAccount(account)) return
    heart.songId ||=
      getQQLikedSongKey(music) ||
      normalizeQQSongId(heart.songMid && (await txApi.getSongIdByMid(heart.songMid)))
    if (!isCurrentPlaylistAccount(account)) return
    if (!heart.songId) throw new Error('无法确认这首歌的 QQ 音乐 ID')
    if (!heart.ownFavorites) heart.confirmed = userState.tx_liked_song_ids.has(heart.songId)
    if (heart.desired === heart.confirmed) return
    if (heart.timer) {
      waitingForQuiet = true
      return
    }
    const like = heart.desired
    finish = heart.finish
    heart.finish = undefined
    await txApi.likeSong(heart.songId, like)
    if (
      !commitPlatformLikeWrite(account, [heart.songId], like, () => {
        rememberQQTrackId(heart.songMid, heart.songId)
      })
    )
      return
    heart.confirmed = like
    wrote = true
    const favorites = userState.tx_subscribed_playlists.find(
      (p) => !p.isCollected && Number(p.dirid) === 201
    )
    if (favorites)
      publishPlaylistTrackChanges({
        source: 'tx',
        listId: favorites.id,
        likes: true,
        ...(like ? { added: [music] } : { removed: [music] }),
      })
    removed = heart.ownFavorites && !like
  } catch (error: any) {
    if (isCurrentPlaylistAccount(account))
      toast(global.i18n.t('op_failed_with_message', { message: error.message }))
  } finally {
    heart.busy = false
    finish?.(removed)
    const current = isCurrentPlaylistAccount(account)
    if (
      current &&
      heart.finish &&
      (finish || waitingForQuiet) &&
      heart.desired !== heart.confirmed
    ) {
      // QQ can reject a reversal immediately after confirming the previous write.
      if (wrote || !heart.timer) schedule(heart)
      notify()
      return
    }
    clearTimeout(heart.timer)
    pending.delete(heart)
    heart.finish?.()
    notify()
  }
}

export const handleTxLikeMusic = (music: LX.Music.MusicInfoOnline, listId?: string) => {
  const account = capturePlaylistAccount('tx')
  if (!account.cookie) {
    toast(global.i18n.t('tx_cookie_required'))
    return
  }
  if (music.source !== 'tx') {
    toast(global.i18n.t('tx_source_only'))
    return
  }
  const { songMid } = resolveQQTrack(music)
  const songId = getQQLikedSongKey(music)
  if (!songId && !songMid) {
    toast(global.i18n.t('op_failed_with_message', { message: '无法确认这首歌的 QQ 音乐 ID' }))
    return
  }
  rememberQQTrackId(songMid, songId)
  let heart = findPending(music, account.version)
  if (!heart) {
    const ownFavorites = isOwnFavoriteList(account, listId)
    const confirmed = ownFavorites || userState.tx_liked_song_ids.has(songId)
    heart = {
      account,
      music,
      songId,
      songMid,
      confirmed,
      desired: confirmed,
      ownFavorites,
      busy: false,
    }
    pending.add(heart)
  }
  heart.songId ||= songId
  heart.songMid ||= songMid
  heart.desired = !heart.desired
  heart.finish?.()
  const promise = new Promise<boolean | undefined>((resolve) => {
    heart.finish = resolve
  })
  schedule(heart)
  notify()
  return promise
}
