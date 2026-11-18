import { LIST_IDS } from '@/config/constant'
import { overwriteListMusics } from '@/core/list'
import { addListMusics } from '@/core/list'
import {
  playList,
  playNext,
  resetRandomNextMusicInfo,
  setNextPlayBatch,
} from '@/core/player/player'
import { setPlaySourceListId } from '@/core/player/playInfo'
import { addTempPlayList } from '@/core/player/tempPlayList'
import settingState from '@/store/setting/state'
import { getListMusicSync } from '@/utils/listManage'
import { confirmDialog, openUrl, shareMusic, toast } from '@/utils/tools'
import { addDislikeInfo, hasDislike } from '@/core/dislikeList'
import playerState from '@/store/player/state'
import musicSdk from '@/utils/musicSdk'
import { toOldMusicInfo } from '@/utils'
import { httpFetch } from '@/utils/request'
import musicDetailApi from '@/utils/musicSdk/wy/musicDetail'
import wyArtist from '@/utils/musicSdk/wy/artist'
import userState from '@/store/user/state'
import { weapi } from '@/utils/musicSdk/wy/utils/crypto.js'
import {
  addWyLikedSong,
  removeWyLikedSong,
  addTxLikedSong,
  removeTxLikedSong,
  addKgLikedSong,
  removeKgLikedSong,
} from '@/store/user/action.ts'
import { navigations } from '@/navigation'

import wyApi from '@/utils/musicSdk/wy/user'
import txApi from '@/utils/musicSdk/tx/user'
import { log } from '@/utils/log'
import { addSongToPlaylist, removeSongsFromPlaylist } from '@/utils/musicSdk/kg/utils/api'

export const handleShowAlbumDetail = (componentId: string, musicInfo: LX.Music.MusicInfoOnline) => {
  const albumId = musicInfo.meta.albumId
  if (!albumId) {
    toast(global.i18n.t('album_info_not_found'))
    return
  }
  const albumInfo = {
    id: albumId,
    mid: (musicInfo.meta as any).albumMid || albumId,
    name: musicInfo.meta.albumName,
    author: musicInfo.singer,
    img: musicInfo.meta.picUrl,
    source: musicInfo.source,
  }
  navigations.pushAlbumDetailScreen(componentId, albumInfo)
}

const sameArtistName = (a: string, b: string) => {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  return x === y || x.includes(y) || y.includes(x)
}

const hasValidArtistId = (source: string, id: string | number | undefined | null) => {
  if (id === undefined || id === null || id === '' || id === 0) return false
  if (source === 'kg') return /^\d+$/.test(String(id))
  return true
}

const resolveArtistByName = async (
  source: 'wy' | 'tx' | 'kg',
  singerName: string
): Promise<{ id: string | number; mid?: string; name: string; picUrl?: string } | null> => {
  const searchResult = await musicSdk[source].musicSearch.searchSinger(
    singerName,
    1,
    source === 'kg' ? 8 : 3
  )
  if (!searchResult?.list?.length) {
    console.log(`[ARTIST_MODAL][search_by_name] source=${source} keyword="${singerName}" no_match reason=empty_result`)
    return null
  }
  console.log(
    `[ARTIST_MODAL][search_by_name] source=${source} keyword="${singerName}" candidates=${searchResult.list.length} detail=${JSON.stringify(
      searchResult.list.map((s: any) => ({
        id: s.id,
        mid: s.mid,
        name: s.name,
        picUrl: s.picUrl ?? '',
      }))
    )}`
  )
  const hit = searchResult.list.find((s: any) => sameArtistName(s.name, singerName))
  if (hit) {
    console.log(
      `[ARTIST_MODAL][search_by_name] hit="${hit.name}" id=${hit.id} picUrl=${hit.picUrl ?? '(none)'}`
    )
    return { id: hit.id, mid: hit.mid, name: hit.name, picUrl: hit.picUrl }
  }
  console.log(
    `[ARTIST_MODAL][search_by_name] no_match reason=no_loose_name_match keyword="${singerName}"`
  )
  return null
}

export const handleShowArtistDetail = async (
  componentId: string,
  musicInfo: LX.Music.MusicInfoOnline,
  preferArtist?: { id?: string | number; mid?: string; name: string },
  opts?: { forceSelector?: boolean }
) => {
  if (musicInfo.source !== 'wy' && musicInfo.source !== 'tx' && musicInfo.source !== 'kg') {
    toast(global.i18n.t('artist_detail_unsupported_source'))
    return
  }

  console.log(
    `[ARTIST_MODAL] user_tapped_artist_area source=${musicInfo.source} song="${musicInfo.name}" singer="${musicInfo.singer ?? ''}" native_artists=${JSON.stringify(
      musicInfo.artists ?? null
    )} forceSelector=${!!opts?.forceSelector} preferArtist=${preferArtist ? JSON.stringify(preferArtist) : '-'}`
  )

  let artists: Array<{ id: string | number; mid?: string; name: string; picUrl?: string }> = (
    musicInfo.artists ?? []
  ).filter((a) => a.id && a.id !== 0)
  console.log(
    `[ARTIST_MODAL] native_artists_usable_after_fake_id_filter=${artists.length} detail=${JSON.stringify(
      artists.map((a) => ({ id: a.id, mid: a.mid, name: a.name }))
    )}`
  )
  let artistsFrom = 'native_artists'

  const droppedArtists = (musicInfo.artists ?? []).filter((a) => !a.id || a.id === 0)
  if (droppedArtists.length) {
    console.log(
      `[ARTIST_MODAL] native_artists_invalid_id_filtered=${droppedArtists.length} detail=${JSON.stringify(
        droppedArtists.map((a) => ({ id: a.id, name: a.name }))
      )} action=fill_by_name_search`
    )
    for (const dropped of droppedArtists) {
      const resolved = await resolveArtistByName(musicInfo.source, dropped.name).catch(() => null)
      if (resolved) {
        if (artists.some((a) => sameArtistName(a.name, resolved.name))) {
          console.log(
            `[ARTIST_MODAL] fake_id_fill_matched="${resolved.name}" action=skip reason=duplicate`
          )
          continue
        }
        artists.push(resolved)
        artistsFrom = 'fake_id_name_fill'
        console.log(
          `[ARTIST_MODAL] fake_id_fill_success name="${dropped.name}" -> real_artist=${JSON.stringify({ id: resolved.id, mid: resolved.mid, name: resolved.name })}`
        )
      } else {
        artists.push({ id: 0, name: dropped.name })
        console.log(
          `[ARTIST_MODAL] fake_id_fill_failed name="${dropped.name}" reason=no_search_hit action=keep_placeholder`
        )
      }
    }
  }

  if (!artists?.length && musicInfo.singer) {
    console.log(
      `[ARTIST_MODAL] native_artists_unavailable action=split_singer_name_search (singer="${musicInfo.singer}")`
    )
    artistsFrom = 'split_singer_search'
    try {
      const singerNames = musicInfo.singer
        .split(/[、,，&/]/)
        .map((s) => s.trim())
        .filter(Boolean)
      const foundArtists: Array<{
        id: string | number
        mid?: string
        name: string
        picUrl?: string
      }> = []

      for (const singerName of singerNames) {
        const found = await resolveArtistByName(musicInfo.source, singerName)
        if (found) foundArtists.push(found)
      }

      if (foundArtists.length === 0 && musicInfo.name) {
        try {
          const response = await httpFetch(
            `https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(musicInfo.name)}&page=1&pagesize=10&userid=0&platform=WebFilter&filter=2&iscorrection=1&area_code=1`
          )
          const { body } = await response.promise
          if (body?.data?.lists?.length) {
            for (const song of body.data.lists) {
              const songName = (song.SongName || '').toLowerCase()
              const targetName = musicInfo.name.toLowerCase()
              if (songName.includes(targetName) || targetName.includes(songName)) {
                if (song.Singers && song.Singers.length > 0) {
                  for (const s of song.Singers) {
                    if (s.id && s.name) {
                      const sName = s.name.toLowerCase()
                      for (const sn of singerNames) {
                        if (sName.includes(sn.toLowerCase()) || sn.toLowerCase().includes(sName)) {
                          foundArtists.push({ id: s.id, name: s.name })
                          break
                        }
                      }
                      if (foundArtists.length > 0) break
                    }
                  }
                  if (foundArtists.length > 0) break
                }
              }
            }
          }
        } catch (e: any) {
          log.error(
            `SEARCH artist_resolve_failed name="${musicInfo.name}" stage=song_search reason=${e?.message ?? 'unknown'}`
          )
        }
      }

      if (foundArtists.length > 0) {
        console.log(
          `[ARTIST_MODAL] song_search_fallback_extracted_artists=${JSON.stringify(foundArtists)} (matched SongName/Singers in ${musicInfo.name} result)`
        )
        artistsFrom = 'song_search_fallback'
        artists = foundArtists
      } else {
        console.log(
          `[ARTIST_MODAL] song_search_fallback_no_artist (no singer name matching split singer in "${musicInfo.name}" result)`
        )
      }
    } catch (error: any) {
      log.error(
        `SEARCH artist_resolve_failed stage=artist_search reason=${error?.message ?? 'unknown'}`
      )
    }
  }

  if (!artists?.length) {
    console.log(`[ARTIST_MODAL] aborted reason=no_usable_artist (native artists and search fallback both failed)`)
    toast(global.i18n.t('artist_info_not_found'))
    return
  }

  if (musicInfo.source === 'tx') {
    for (const a of artists as Array<{
      id: string | number
      mid?: string
      name: string
      picUrl?: string
    }>) {
      if (!a.picUrl && a.mid) {
        a.picUrl = `https://y.gtimg.cn/music/photo_new/T001R500x500M000${a.mid}.jpg`
        console.log(`[ARTIST_MODAL][avatar] tx_build_direct_url_by_mid name="${a.name}" url=${a.picUrl}`)
      } else if (!a.picUrl && !a.mid) {
        console.log(`[ARTIST_MODAL][avatar] tx_failed name="${a.name}" reason=no_picUrl_no_mid`)
      }
    }
  } else if (musicInfo.source === 'wy') {
    const missing = (
      artists as Array<{ id: string | number; name: string; picUrl?: string }>
    ).filter((a) => !a.picUrl && a.id && a.id !== 0)
    if (missing.length) {
      console.log(
        `[ARTIST_MODAL][avatar] wy_artists_pending_avatar=${JSON.stringify(missing.map((a) => a.name))}`
      )
      await Promise.all(
        missing.map(async (a) => {
          try {
            const res = await musicSdk['wy'].musicSearch.searchSinger(String(a.name), 1, 3)
            const found = res?.list?.find((s: any) => String(s?.id) === String(a.id))
            const picUrl: string = found?.picUrl || ''
            if (picUrl) {
              a.picUrl = picUrl
              console.log(
                `[ARTIST_MODAL][avatar] wy_avatar_filled(search) name="${a.name}" id=${a.id} url=${picUrl}`
              )
              return
            }
            console.log(
              `[ARTIST_MODAL][avatar] wy_search_fill_no_image name="${a.name}" id=${a.id} reason=${
                res?.list?.length
                  ? `result_count=${res.list.length}${found ? ',id_matched_no_picUrl' : ',no_artist_with_same_id'}`
                  : 'empty_result'
              } action=fallback_to_artist_detail_api`
            )
            const detail = await wyArtist.getDetail(String(a.id))
            const artist = (detail as any)?.artist || detail
            const pic = artist?.img1v1Url || artist?.picUrl || artist?.avatar || artist?.cover || ''
            if (pic) {
              a.picUrl = pic
              console.log(
                `[ARTIST_MODAL][avatar] wy_avatar_filled(detail_api) name="${a.name}" id=${a.id} url=${pic}`
              )
            } else {
              console.log(
                `[ARTIST_MODAL][avatar] wy_avatar_fill_failed name="${a.name}" id=${a.id} reason=detail_api_no_image_field image_fields=${JSON.stringify(
                  {
                    img1v1Url: artist?.img1v1Url ?? null,
                    picUrl: artist?.picUrl ?? null,
                    avatar: artist?.avatar ?? null,
                    cover: artist?.cover ?? null,
                  }
                )}`
              )
            }
          } catch (error) {
            console.log(
              `[ARTIST_MODAL][avatar] wy_avatar_fill_failed name="${a.name}" id=${a.id} reason=request_error ${(error as any)?.message ?? 'unknown'}`
            )
            log.warn(
              `SEARCH artist_pic_backfill_failed name="${a.name}" reason=${(error as any)?.message ?? 'unknown'} action=skip`
            )
          }
        })
      )
    }
  }

  const onSelect = (artist: {
    id: string | number
    mid?: string
    name: string
    picUrl?: string
  }) => {
    if (!hasValidArtistId(musicInfo.source, artist.id)) {
      console.log(
        `[ARTIST_MODAL] selected_artist_no_valid_id (placeholder) name="${artist.name}" id=${artist.id} action=toast_no_navigate`
      )
      toast(global.i18n.t('artist_detail_not_found', { name: artist.name }))
      return
    }
    try {
      navigations.pushArtistDetailScreen(componentId, {
        id: String(artist.id),
        mid: artist.mid,
        name: artist.name,
        picUrl: artist.picUrl,
        source: musicInfo.source,
      })
    } catch (error: any) {
      log.error(
        `SEARCH artist_page_open_failed id=${artist.id} name="${artist.name}" source=${musicInfo.source} reason=${error?.message ?? 'unknown'}`
      )
    }
  }

  if (preferArtist) {
    const matched = (
      artists as Array<{ id: string | number; mid?: string; name: string; picUrl?: string }>
    ).find(
      (a) => sameArtistName(a.name, preferArtist.name) && hasValidArtistId(musicInfo.source, a.id)
    )
    if (matched) {
      onSelect(matched)
      return
    }
    const resolved = await resolveArtistByName(musicInfo.source, preferArtist.name).catch(
      () => null
    )
    if (resolved) {
      onSelect(resolved)
      return
    }
    toast(global.i18n.t('artist_not_found', { name: preferArtist.name }))
    return
  }

  console.log(
    `[ARTIST_MODAL] show artists=${artists.length} artists_from=${artistsFrom} decision=${
      opts?.forceSelector
        ? 'detail_page_unified_modal'
        : artists.length > 1
          ? 'multiple_artists'
          : 'single_artist_direct_jump'
    } avatars=${JSON.stringify(
      (artists as Array<{ id: string | number; mid?: string; name: string; picUrl?: string }>).map(
        (a) => ({ id: a.id, mid: a.mid, name: a.name, picUrl: a.picUrl ?? '(none, modal fallback)' })
      )
    )}`
  )
  if (artists.length > 1 || opts?.forceSelector) {
    global.app_event.showArtistSelector(artists, onSelect)
  } else if (artists.length === 1) {
    onSelect(artists[0])
  }
}

export const handleLikeMusic = async (musicInfo: LX.Music.MusicInfoOnline) => {
  const cookie = settingState.setting['common.wy_cookie']
  if (!cookie) {
    toast(global.i18n.t('wy_cookie_required'))
    return
  }
  if (musicInfo.source !== 'wy') {
    toast(global.i18n.t('wy_source_only'))
    return
  }

  const songId = musicInfo.meta.songId
  const isLiked = userState.wy_liked_song_ids.has(String(songId))
  const like = !isLiked

  try {
    await wyApi.likeSong(songId, like)
    if (like) {
      toast(global.i18n.t('like_success'))
      addWyLikedSong(songId)
    } else {
      toast(global.i18n.t('unlike_success'))
      removeWyLikedSong(songId)
    }
  } catch (error: any) {
    toast(global.i18n.t('op_failed_with_message', { message: error.message }))
  }
}

export const handleTxLikeMusic = async (musicInfo: LX.Music.MusicInfoOnline) => {
  const cookie = settingState.setting['common.tx_cookie']
  if (!cookie) {
    toast(global.i18n.t('tx_cookie_required'))
    return
  }
  if (musicInfo.source !== 'tx') {
    toast(global.i18n.t('tx_source_only'))
    return
  }

  const rawSongMid =
    (musicInfo.meta as any).songmid || (musicInfo.meta as any).strMediaMid || musicInfo.id
  const songMid =
    typeof rawSongMid === 'string' && rawSongMid.startsWith('tx_')
      ? rawSongMid.slice(3)
      : rawSongMid
  const songId = (musicInfo.meta as any).id

  const isNumericId = songId && /^\d+$/.test(String(songId))

  const likeKey = isNumericId ? String(songId) : songMid

  const songIdentifier = isNumericId ? String(songId) : songMid

  const isLiked = userState.tx_liked_song_ids.has(likeKey)
  const like = !isLiked

  try {
    await txApi.likeSong(songIdentifier, like)
    if (like) {
      toast(global.i18n.t('like_success'))
      addTxLikedSong(likeKey)
    } else {
      toast(global.i18n.t('unlike_success'))
      removeTxLikedSong(likeKey)
    }
  } catch (error: any) {
    toast(global.i18n.t('op_failed_with_message', { message: error.message }))
  }
}

export const handleKgLikeMusic = async (musicInfo: LX.Music.MusicInfoOnline) => {
  const cookie = settingState.setting['common.kg_cookie']
  if (!cookie) {
    toast(global.i18n.t('kg_cookie_required'))
    return
  }
  if (musicInfo.source !== 'kg') {
    toast(global.i18n.t('kg_source_only'))
    return
  }

  const meta = musicInfo.meta as any
  const songHash = meta.hash || ''
  const songId = musicInfo.meta.songId
  const likeKey = songHash || String(songId)
  const isLiked = userState.kg_liked_song_ids.has(likeKey)
  const like = !isLiked

  try {
    if (like) {
      const { getUserPlaylists, getPlaylistSongs } = await import('@/utils/musicSdk/kg/utils/api')
      const playlistsResult = await getUserPlaylists(cookie)
      if (!playlistsResult.success || !playlistsResult.data) {
        toast(global.i18n.t('playlist_list_fetch_failed'))
        return
      }

      const favoritesPlaylist = playlistsResult.data.createdList.find((p: any) => p.isFavorites)
      if (!favoritesPlaylist || !favoritesPlaylist.listid) {
        toast(global.i18n.t('like_playlist_not_found'))
        return
      }

      const meta = musicInfo.meta as any
      const songInfo = {
        name: musicInfo.name || '',
        hash: meta.hash || meta.songmid || songId,
        album_id: meta.albumId ? Number(meta.albumId) : 0,
        mixsongid: meta.mixsongid ? Number(meta.mixsongid) : 0,
      }

      const result = await addSongToPlaylist(cookie, favoritesPlaylist.listid, songInfo)
      if (result.success) {
        toast(global.i18n.t('like_success'))
        addKgLikedSong(likeKey)
      } else {
        toast(global.i18n.t('op_failed_with_message', { message: result.message }))
      }
    } else {
      const { getUserPlaylists, getPlaylistSongs } = await import('@/utils/musicSdk/kg/utils/api')
      const playlistsResult = await getUserPlaylists(cookie)
      if (!playlistsResult.success || !playlistsResult.data) {
        toast(global.i18n.t('playlist_list_fetch_failed'))
        return
      }

      const favoritesPlaylist = playlistsResult.data.createdList.find((p: any) => p.isFavorites)
      if (!favoritesPlaylist || !favoritesPlaylist.listid) {
        toast(global.i18n.t('like_playlist_not_found'))
        return
      }

      const songsResult = await getPlaylistSongs(cookie, favoritesPlaylist.id, 1, 500)
      if (!songsResult.success || !songsResult.data?.list) {
        toast(global.i18n.t('playlist_songs_fetch_failed'))
        return
      }

      const meta = musicInfo.meta as any
      const songHash = (meta.hash || '').toString().toLowerCase()
      if (global.lx.isEnableLog)
        console.log('[KUGOU][like] find_song:', { songHash, totalSongs: songsResult.data.list.length })

      const targetSong = songsResult.data.list.find((s: any) => {
        const sHash = (s.hash || '').toString().toLowerCase()
        return sHash === songHash || sHash.includes(songHash) || songHash.includes(sHash)
      })

      if (global.lx.isEnableLog)
        console.log('[KUGOU][like] song_found:', {
          found: !!targetSong,
          fileId: targetSong?.fileId,
          listid: favoritesPlaylist.listid,
        })

      if (targetSong && targetSong.fileId && targetSong.fileId !== 0) {
        const removeResult = await removeSongsFromPlaylist(cookie, favoritesPlaylist.listid, [
          Number(targetSong.fileId),
        ])
        if (removeResult.success) {
          toast(global.i18n.t('unlike_success'))
          removeKgLikedSong(likeKey)
        } else {
          toast(global.i18n.t('op_failed_with_message', { message: removeResult.message }))
        }
      } else {
        toast(global.i18n.t('song_info_not_found'))
      }
    }
  } catch (error: any) {
    toast(global.i18n.t('op_failed_with_message', { message: error.message }))
  }
}

/**
 * Single-song play: the song is appended to the preview list and played there, so the queue
 * no longer knows which playlist it came from. `sourceListId` keeps that for locating.
 */
export const handlePlay = (musicInfo: LX.Music.MusicInfoOnline, sourceListId?: string | null) => {
  void addListMusics(
    LIST_IDS.DEFAULT,
    [musicInfo],
    settingState.setting['list.addMusicLocationType']
  ).then(() => {
    const index = getListMusicSync(LIST_IDS.DEFAULT).findIndex((m) => m.id == musicInfo.id)
    if (index < 0) return
    setPlaySourceListId(sourceListId ?? null)
    void playList(LIST_IDS.DEFAULT, index)
  })
}
/**
 * Play next: **insert the selected songs right after the current song of the active queue**,
 * so they stay visible in the list.
 *
 * 2026-11-05, third fix: this used to call `addTempPlayList` (the `tempPlayList` queue). That
 * could interject via `playNext`, but those entries **never appear in the playlist UI**, which
 * only renders the active list's data, so the user saw nothing happen and reported "it was not
 * added". The songs are now inserted into the list itself, with full-path logging.
 */
export const handlePlayLater = (
  musicInfo: LX.Music.MusicInfoOnline,
  selectedList: LX.Music.MusicInfoOnline[],
  onCancelSelect: () => void,
  listId: string | null
) => {
  const list = selectedList.length ? selectedList : [musicInfo]
  const playerListId = playerState.playInfo.playerListId
  const playIndex = playerState.playInfo.playerPlayIndex
  const current = playerListId ? getListMusicSync(playerListId) : []
  console.log(
    `[PLAY_LATER] start count=${list.length} from=${listId ?? 'none'} playerListId=${playerListId ?? 'none'} playIndex=${playIndex} current_len=${current.length} temp_len=${playerState.tempPlayList.length}`
  )

  // No queue is playing, so the temp queue is the only way to interject.
  if (!playerListId || !current.length) {
    addTempPlayList(list.map((item) => ({ listId, musicInfo: item })))
    console.log(`[PLAY_LATER] fallback_temp_queue temp_len=${playerState.tempPlayList.length}`)
    toast(`已加入播放队列（${list.length} 首）`)
    onCancelSelect()
    return
  }

  const insertAt = Math.max(0, playIndex + 1)
  const next = [...current]
  next.splice(insertAt, 0, ...list)
  void overwriteListMusics(playerListId, next as LX.Music.MusicInfo[])
    .then(() => {
      console.log(
        `[PLAY_LATER] inserted at=${insertAt} count=${list.length} new_len=${next.length} playIndex=${playerState.playInfo.playerPlayIndex}`
      )
      if (settingState.setting['player.togglePlayMethod'] === 'random') {
        resetRandomNextMusicInfo()
        setNextPlayBatch(
          list.map((musicInfo) => ({ musicInfo, listId: playerListId, isTempPlay: false }))
        )
      }
      toast(`已加入下一首播放（${list.length} 首）`)
      onCancelSelect()
    })
    .catch((error: any) => {
      console.warn(`[PLAY_LATER] insert_failed reason=${error?.message ?? error}`)
      toast(
        global.i18n.t('op_failed_with_message', {
          message: error?.message ?? String(error),
        })
      )
    })
}

export const handleShare = (musicInfo: LX.Music.MusicInfoOnline) => {
  shareMusic(
    settingState.setting['common.shareType'],
    settingState.setting['download.fileName'],
    musicInfo
  )
}

export const handleShowMusicSourceDetail = async (minfo: LX.Music.MusicInfoOnline) => {
  const url = musicSdk[minfo.source as LX.OnlineSource]?.getMusicDetailPageUrl(
    toOldMusicInfo(minfo)
  )
  if (!url) return
  void openUrl(url)
}

export const handleDislikeMusic = async (musicInfo: LX.Music.MusicInfoOnline, listId?: string) => {
  if (listId === 'dailyrec_wy') {
    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) {
      toast(global.i18n.t('wy_cookie_required'))
      return
    }

    const songId = musicInfo.id.replace('wy_', '')

    try {
      const { body, statusCode } = await httpFetch(
        'https://music.163.com/weapi/v2/discovery/recommend/dislike',
        {
          method: 'post',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
            origin: 'https://music.163.com',
            Referer: 'https://music.163.com',
            cookie,
          },
          form: weapi({
            resId: songId,
            resType: 4,
            sceneType: 1,
          }),
        }
      ).promise

      if (statusCode == 200 && body.code === 200) {
        const newMusicResult = await musicDetailApi.filterList({
          songs: [body.data],
          privileges: [],
          forceQualityDetail: true,
        })
        if (newMusicResult.length) {
          const newMusicInfo = newMusicResult[0]
          global.list_event.daily_rec_music_replace(
            musicInfo.id,
            newMusicInfo as LX.Music.MusicInfoOnline
          )
          toast(global.i18n.t('op_success'))
        } else {
          global.list_event.daily_rec_music_replace(musicInfo.id, null)
          toast(global.i18n.t('op_success'))
        }
      } else {
        toast(global.i18n.t('op_failed'))
      }
    } catch (error: any) {
      toast(global.i18n.t('op_failed_with_message', { message: error.message }))
    }
    return
  }

  // --- For other lists, keep the original local "dislike" logic ---
  const confirm = await confirmDialog({
    message: musicInfo.singer
      ? global.i18n.t('lists_dislike_music_singer_tip', {
          name: musicInfo.name,
          singer: musicInfo.singer,
        })
      : global.i18n.t('lists_dislike_music_tip', { name: musicInfo.name }),
    cancelButtonText: global.i18n.t('cancel_button_text_2'),
    confirmButtonText: global.i18n.t('confirm_button_text'),
    bgClose: false,
  })
  if (!confirm) return
  await addDislikeInfo([{ name: musicInfo.name, singer: musicInfo.singer }])
  toast(global.i18n.t('lists_dislike_music_add_tip'))
  if (hasDislike(playerState.playMusicInfo.musicInfo)) {
    void playNext(true)
  }
}
