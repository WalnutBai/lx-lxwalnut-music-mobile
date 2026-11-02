import { LIST_IDS } from '@/config/constant'
import { addListMusics } from '@/core/list'
import { playList, playNext } from '@/core/player/player'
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
    console.log(`[歌手弹窗][按名搜索] source=${source} 关键词="${singerName}" 未命中：搜索结果为空`)
    return null
  }
  console.log(
    `[歌手弹窗][按名搜索] source=${source} 关键词="${singerName}" 候选数=${searchResult.list.length} 候选=${JSON.stringify(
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
      `[歌手弹窗][按名搜索] 命中="${hit.name}" id=${hit.id} picUrl=${hit.picUrl ?? '(无)'}`
    )
    return { id: hit.id, mid: hit.mid, name: hit.name, picUrl: hit.picUrl }
  }
  console.log(
    `[歌手弹窗][按名搜索] 未命中：候选里没有与「${singerName}」名字宽松匹配（全等/互相包含）的`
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
    `[歌手弹窗] 用户点击歌手区 source=${musicInfo.source} 歌曲="${musicInfo.name}" singer="${musicInfo.singer ?? ''}" 原生artists=${JSON.stringify(
      musicInfo.artists ?? null
    )} forceSelector=${!!opts?.forceSelector} preferArtist=${preferArtist ? JSON.stringify(preferArtist) : '-'}`
  )

  let artists: Array<{ id: string | number; mid?: string; name: string; picUrl?: string }> = (
    musicInfo.artists ?? []
  ).filter((a) => a.id && a.id !== 0)
  console.log(
    `[歌手弹窗] 原生 artists 过滤假 id 后可用=${artists.length} 明细=${JSON.stringify(
      artists.map((a) => ({ id: a.id, mid: a.mid, name: a.name }))
    )}`
  )
  let artistsFrom = '原生artists'

  const droppedArtists = (musicInfo.artists ?? []).filter((a) => !a.id || a.id === 0)
  if (droppedArtists.length) {
    console.log(
      `[歌手弹窗] 原生 artists 中有 ${droppedArtists.length} 位 id 无效被过滤=${JSON.stringify(
        droppedArtists.map((a) => ({ id: a.id, name: a.name }))
      )}，按名搜索补全`
    )
    for (const dropped of droppedArtists) {
      const resolved = await resolveArtistByName(musicInfo.source, dropped.name).catch(() => null)
      if (resolved) {
        if (artists.some((a) => sameArtistName(a.name, resolved.name))) {
          console.log(
            `[歌手弹窗] 假 id 补全命中「${resolved.name}」但与已有歌手重复，跳过（不重复展示）`
          )
          continue
        }
        artists.push(resolved)
        artistsFrom = '假id按名补全'
        console.log(
          `[歌手弹窗] 假 id 补全成功 name="${dropped.name}" → 真实歌手=${JSON.stringify({ id: resolved.id, mid: resolved.mid, name: resolved.name })}`
        )
      } else {
        artists.push({ id: 0, name: dropped.name })
        console.log(
          `[歌手弹窗] 假 id 补全失败 name="${dropped.name}"：搜索无命中，保留名字占位进弹窗（选中时提示）`
        )
      }
    }
  }

  if (!artists?.length && musicInfo.singer) {
    console.log(
      `[歌手弹窗] 原生 artists 不可用，按 singer 拆名搜索补全（singer="${musicInfo.singer}"）`
    )
    artistsFrom = 'singer拆名搜索'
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
          `[歌手弹窗] 歌曲搜索兜底提取歌手=${JSON.stringify(foundArtists)}（来源=${musicInfo.name} 的搜索结果 SongName/Singers 匹配）`
        )
        artistsFrom = 'kg歌曲搜索兜底'
        artists = foundArtists
      } else {
        console.log(
          `[歌手弹窗] 歌曲搜索兜底未提取到任何歌手（搜索「${musicInfo.name}」结果里没有歌手名与 singer 拆名匹配的）`
        )
      }
    } catch (error: any) {
      log.error(
        `SEARCH artist_resolve_failed stage=artist_search reason=${error?.message ?? 'unknown'}`
      )
    }
  }

  if (!artists?.length) {
    console.log(`[歌手弹窗] 中止：解析不到任何可用歌手（原生 artists 与搜索补全都失败）`)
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
        console.log(`[歌手弹窗][头像] tx 按 mid 拼直链 name="${a.name}" url=${a.picUrl}`)
      } else if (!a.picUrl && !a.mid) {
        console.log(`[歌手弹窗][头像] tx 失败 name="${a.name}"：无 picUrl 且无 mid，拼不了直链`)
      }
    }
  } else if (musicInfo.source === 'wy') {
    const missing = (
      artists as Array<{ id: string | number; name: string; picUrl?: string }>
    ).filter((a) => !a.picUrl && a.id && a.id !== 0)
    if (missing.length) {
      console.log(
        `[歌手弹窗][头像] wy 待回填头像的歌手=${JSON.stringify(missing.map((a) => a.name))}`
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
                `[歌手弹窗][头像] wy 回填成功(搜索) name="${a.name}" id=${a.id} url=${picUrl}`
              )
              return
            }
            console.log(
              `[歌手弹窗][头像] wy 搜索回填未拿到图 name="${a.name}" id=${a.id}：${
                res?.list?.length
                  ? `结果 ${res.list.length} 条${found ? '，同 id 命中但无 picUrl' : '，无同 id 歌手'}`
                  : '搜索结果为空'
              }，走二级兜底：歌手详情接口`
            )
            const detail = await wyArtist.getDetail(String(a.id))
            const artist = (detail as any)?.artist || detail
            const pic = artist?.img1v1Url || artist?.picUrl || artist?.avatar || artist?.cover || ''
            if (pic) {
              a.picUrl = pic
              console.log(
                `[歌手弹窗][头像] wy 回填成功(详情接口) name="${a.name}" id=${a.id} url=${pic}`
              )
            } else {
              console.log(
                `[歌手弹窗][头像] wy 回填失败 name="${a.name}" id=${a.id}：详情接口返回但无任何图字段=${JSON.stringify(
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
              `[歌手弹窗][头像] wy 回填失败 name="${a.name}" id=${a.id}：请求异常 ${(error as any)?.message ?? 'unknown'}`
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
        `[歌手弹窗] 用户选中的歌手无有效 id（占位项）name="${artist.name}" id=${artist.id}，提示后不跳转`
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
    `[歌手弹窗] 弹窗展示歌手数=${artists.length} 歌手来源=${artistsFrom} 弹窗判定=${
      opts?.forceSelector
        ? '详情页统一弹窗(forceSelector)'
        : artists.length > 1
          ? '多位歌手'
          : '单歌手直跳'
    } 头像情况=${JSON.stringify(
      (artists as Array<{ id: string | number; mid?: string; name: string; picUrl?: string }>).map(
        (a) => ({ id: a.id, mid: a.mid, name: a.name, picUrl: a.picUrl ?? '(无→弹窗走兜底/占位)' })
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
        console.log('[KgLike] 查找歌曲:', { songHash, totalSongs: songsResult.data.list.length })

      const targetSong = songsResult.data.list.find((s: any) => {
        const sHash = (s.hash || '').toString().toLowerCase()
        return sHash === songHash || sHash.includes(songHash) || songHash.includes(sHash)
      })

      if (global.lx.isEnableLog)
        console.log('[KgLike] 找到歌曲:', {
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

export const handlePlay = (musicInfo: LX.Music.MusicInfoOnline) => {
  void addListMusics(
    LIST_IDS.DEFAULT,
    [musicInfo],
    settingState.setting['list.addMusicLocationType']
  ).then(() => {
    const index = getListMusicSync(LIST_IDS.DEFAULT).findIndex((m) => m.id == musicInfo.id)
    if (index < 0) return
    void playList(LIST_IDS.DEFAULT, index)
  })
}
export const handlePlayLater = (
  musicInfo: LX.Music.MusicInfoOnline,
  selectedList: LX.Music.MusicInfoOnline[],
  onCancelSelect: () => void,
  listId: string | null
) => {
  if (selectedList.length) {
    addTempPlayList(selectedList.map((item) => ({ listId, musicInfo: item })))
    onCancelSelect()
  } else {
    addTempPlayList([{ listId, musicInfo }])
  }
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
