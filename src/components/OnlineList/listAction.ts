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
import commonState from '@/store/common/state'
import wyApi from '@/utils/musicSdk/wy/user'
import txApi from '@/utils/musicSdk/tx/user'
import { log } from '@/utils/log'
import { addSongToPlaylist, removeSongsFromPlaylist } from '@/utils/musicSdk/kg/utils/api'

export const handleShowAlbumDetail = (componentId: string, musicInfo: LX.Music.MusicInfoOnline) => {
  const albumId = musicInfo.meta.albumId
  if (!albumId) {
    toast('专辑信息不存在')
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

/** 名字宽松匹配（与搜索补全的校验一致）：全等或互相包含，忽略大小写。 */
const sameArtistName = (a: string, b: string) => {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  return x === y || x.includes(y) || y.includes(x)
}

/** 歌手 id 是否可直接用于跳转。kg 的歌手 id 是纯数字 —— StyleTwo 兜底拆分会拿歌手名当 id（`{ id: name }`），这种假 id 必须拦下来走按名搜索。 */
const hasValidArtistId = (source: string, id: string | number | undefined | null) => {
  if (id === undefined || id === null || id === '' || id === 0) return false
  if (source === 'kg') return /^\d+$/.test(String(id))
  return true
}

/**
 * 按歌手名搜索并做名字匹配校验，返回名字命中的那位（含 id/mid/name/picUrl），失败返回 null。
 * ⚠️ 不只看第一位：kg 的 searchSinger 是「用歌手名搜歌 → 从结果歌曲里提取歌手」的间接法，
 * 合唱曲会带回其他歌手；wy/tx 的歌手搜索也可能有同名前后缀。所以在返回列表里找名字匹配的。
 * kg 取 8 个（间接法命中面小）、其余取 3 个。
 */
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
      searchResult.list.map((s: any) => ({ id: s.id, mid: s.mid, name: s.name, picUrl: s.picUrl ?? '' }))
    )}`
  )
  const hit = searchResult.list.find((s: any) => sameArtistName(s.name, singerName))
  if (hit) {
    console.log(`[歌手弹窗][按名搜索] 命中="${hit.name}" id=${hit.id} picUrl=${hit.picUrl ?? '(无)'}`)
    return { id: hit.id, mid: hit.mid, name: hit.name, picUrl: hit.picUrl }
  }
  console.log(`[歌手弹窗][按名搜索] 未命中：候选里没有与「${singerName}」名字宽松匹配（全等/互相包含）的`)
  return null
}

export const handleShowArtistDetail = async (
  componentId: string,
  musicInfo: LX.Music.MusicInfoOnline,
  /**
   * 用户点名要看的歌手（播放详情页逐个歌手可点击的场景）。
   * 不传 = 旧语义（整首歌解析，多人时弹选择器）。
   * 传入后优先跳这位 —— 否则会落回「整首歌解析 → 永远命中第一位」的链路，
   * 这是「多歌手点谁都跳第一位」bug 的根源（kg 无 artists 只能按名搜，第二位常匹配失败）。
   */
  preferArtist?: { id?: string | number; mid?: string; name: string },
  /**
   * forceSelector（2026-09-26 用户定稿）：播放详情页点歌手无论几位都弹艺人选择窗，
   * 不再「单人直跳」。其余入口（列表页等）不传保持旧语义。
   */
  opts?: { forceSelector?: boolean }
) => {
  if (musicInfo.source !== 'wy' && musicInfo.source !== 'tx' && musicInfo.source !== 'kg') {
    toast('暂不支持该音源查看歌手详情')
    return
  }

  // ===== 调试日志（09-26）：①当前歌曲有哪些歌手 ②弹窗展示谁、为什么 ③头像链路 =====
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
  // 弹窗歌手的来源判定（原生数据 or 搜索补全 or 兜底）
  let artistsFrom = '原生artists'

  // 09-26 bug 修复：wy 合唱曲的嘉宾歌手原生接口常返回 id=0（如「nein、sana」里 sana id=0），
  // 直接按假 id 过滤会让弹窗少歌手（实测两位只显示一位）。
  // 处理：被过滤的歌手按名搜索补全真 id+头像；补不到的保留「名字占位」进弹窗，
  // 选中时提示无法打开（见 onSelect 守卫），绝不再静默丢人。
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
    console.log(`[歌手弹窗] 原生 artists 不可用，按 singer 拆名搜索补全（singer="${musicInfo.singer}"）`)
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
        console.log(`[歌手弹窗] 歌曲搜索兜底未提取到任何歌手（搜索「${musicInfo.name}」结果里没有歌手名与 singer 拆名匹配的）`)
      }
    } catch (error: any) {
      log.error(`SEARCH artist_resolve_failed stage=artist_search reason=${error?.message ?? 'unknown'}`)
    }
  }

  if (!artists?.length) {
    console.log(`[歌手弹窗] 中止：解析不到任何可用歌手（原生 artists 与搜索补全都失败）`)
    toast('未找到该歌曲的歌手信息')
    return
  }

  // 补全歌手头像（ArtistSelectorModal.getArtistImage 读 picUrl）
  // tx: musicInfo.artists 只有 id/mid/name，按 mid 拼 y.gtimg.cn 头像直链
  if (musicInfo.source === 'tx') {
    for (const a of artists as Array<{ id: string | number; mid?: string; name: string; picUrl?: string }>) {
      if (!a.picUrl && a.mid) {
        a.picUrl = `https://y.gtimg.cn/music/photo_new/T001R500x500M000${a.mid}.jpg`
        console.log(`[歌手弹窗][头像] tx 按 mid 拼直链 name="${a.name}" url=${a.picUrl}`)
      } else if (!a.picUrl && !a.mid) {
        console.log(`[歌手弹窗][头像] tx 失败 name="${a.name}"：无 picUrl 且无 mid，拼不了直链`)
      }
    }
  } else if (musicInfo.source === 'wy') {
    // wy: musicInfo.artists (item.ar) 只有 {id,name}，无图片直链（网易云图片走 picId+CDN）。
    // 用已有 searchSinger 的 picUrl（cloudsearch 透传的图片直链）按名字回填。
    const missing = (artists as Array<{ id: string | number; name: string; picUrl?: string }>).filter(
      (a) => !a.picUrl && a.id && a.id !== 0
    )
    if (missing.length) {
      console.log(`[歌手弹窗][头像] wy 待回填头像的歌手=${JSON.stringify(missing.map((a) => a.name))}`)
      await Promise.all(
        missing.map(async (a) => {
          try {
            const res = await musicSdk['wy'].musicSearch.searchSinger(String(a.name), 1, 3)
            const found = res?.list?.find(
              (s: any) => String(s?.id) === String(a.id)
            )
            const picUrl: string = found?.picUrl || ''
            if (picUrl) {
              a.picUrl = picUrl
              console.log(`[歌手弹窗][头像] wy 回填成功(搜索) name="${a.name}" id=${a.id} url=${picUrl}`)
              return
            }
            console.log(
              `[歌手弹窗][头像] wy 搜索回填未拿到图 name="${a.name}" id=${a.id}：${
                res?.list?.length
                  ? `结果 ${res.list.length} 条${found ? '，同 id 命中但无 picUrl' : '，无同 id 歌手'}`
                  : '搜索结果为空'
              }，走二级兜底：歌手详情接口`
            )
            // 二级兜底（09-26 bug 修复）：搜索接口的 picUrl 经常缺失（实测日志：
            // 搜索有结果但无同 id 图），但歌手详情接口能稳定拿到 img1v1Url ——
            // StyleTwo 信息页取头像用的就是它，实测有效。
            const detail = await wyArtist.getDetail(String(a.id))
            const artist = (detail as any)?.artist || detail
            const pic =
              artist?.img1v1Url || artist?.picUrl || artist?.avatar || artist?.cover || ''
            if (pic) {
              a.picUrl = pic
              console.log(`[歌手弹窗][头像] wy 回填成功(详情接口) name="${a.name}" id=${a.id} url=${pic}`)
            } else {
              console.log(
                `[歌手弹窗][头像] wy 回填失败 name="${a.name}" id=${a.id}：详情接口返回但无任何图字段=${JSON.stringify({
                  img1v1Url: artist?.img1v1Url ?? null,
                  picUrl: artist?.picUrl ?? null,
                  avatar: artist?.avatar ?? null,
                  cover: artist?.cover ?? null,
                })}`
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

  const onSelect = (artist: { id: string | number; mid?: string; name: string; picUrl?: string }) => {
    // 占位项（搜索补全失败的 id=0 歌手）：没有可跳转的 id，提示而非打开必挂的详情页
    if (!hasValidArtistId(musicInfo.source, artist.id)) {
      console.log(
        `[歌手弹窗] 用户选中的歌手无有效 id（占位项）name="${artist.name}" id=${artist.id}，提示后不跳转`
      )
      toast(`未找到歌手「${artist.name}」的详情`)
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

  // 用户点名了某位歌手：优先跳这位，不落回「整首歌解析」的旧链路。
  // 解析结果里找不到（kg 兜底拆分的假 id / 搜索补全只命中了别人）→ 按名字单独搜。
  if (preferArtist) {
    const matched = (
      artists as Array<{ id: string | number; mid?: string; name: string; picUrl?: string }>
    ).find((a) => sameArtistName(a.name, preferArtist.name) && hasValidArtistId(musicInfo.source, a.id))
    if (matched) {
      onSelect(matched)
      return
    }
    const resolved = await resolveArtistByName(musicInfo.source, preferArtist.name).catch(() => null)
    if (resolved) {
      onSelect(resolved)
      return
    }
    toast(`未找到歌手「${preferArtist.name}」`)
    return
  }

  // forceSelector：哪怕只有一位也弹选择窗（播放详情页统一交互，用户点一下确认再进详情）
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
    toast('请先设置网易云 Cookie')
    return
  }
  if (musicInfo.source !== 'wy') {
    toast('非网易云音源无法执行此操作')
    return
  }

  const songId = musicInfo.meta.songId
  const isLiked = userState.wy_liked_song_ids.has(String(songId))
  const like = !isLiked

  try {
    await wyApi.likeSong(songId, like)
    if (like) {
      toast('喜欢成功')
      addWyLikedSong(songId)
    } else {
      toast('取消喜欢成功')
      removeWyLikedSong(songId)
    }
  } catch (error: any) {
    toast(`操作失败: ${error.message}`)
  }
}

export const handleTxLikeMusic = async (musicInfo: LX.Music.MusicInfoOnline) => {
  const cookie = settingState.setting['common.tx_cookie']
  if (!cookie) {
    toast('请先设置QQ音乐 Cookie')
    return
  }
  if (musicInfo.source !== 'tx') {
    toast('非QQ音源无法执行此操作')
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
      toast('喜欢成功')
      addTxLikedSong(likeKey)
    } else {
      toast('取消喜欢成功')
      removeTxLikedSong(likeKey)
    }
  } catch (error: any) {
    toast(`操作失败: ${error.message}`)
  }
}

export const handleKgLikeMusic = async (musicInfo: LX.Music.MusicInfoOnline) => {
  const cookie = settingState.setting['common.kg_cookie']
  if (!cookie) {
    toast('请先设置酷狗音乐 Cookie')
    return
  }
  if (musicInfo.source !== 'kg') {
    toast('非酷狗音源无法执行此操作')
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
        toast('获取歌单列表失败')
        return
      }

      const favoritesPlaylist = playlistsResult.data.createdList.find((p: any) => p.isFavorites)
      if (!favoritesPlaylist || !favoritesPlaylist.listid) {
        toast('未找到“我喜欢”歌单')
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
        toast('喜欢成功')
        addKgLikedSong(likeKey)
      } else {
        toast(`操作失败: ${result.message}`)
      }
    } else {
      const { getUserPlaylists, getPlaylistSongs } = await import('@/utils/musicSdk/kg/utils/api')
      const playlistsResult = await getUserPlaylists(cookie)
      if (!playlistsResult.success || !playlistsResult.data) {
        toast('获取歌单列表失败')
        return
      }

      const favoritesPlaylist = playlistsResult.data.createdList.find((p: any) => p.isFavorites)
      if (!favoritesPlaylist || !favoritesPlaylist.listid) {
        toast('未找到“我喜欢”歌单')
        return
      }

      const songsResult = await getPlaylistSongs(cookie, favoritesPlaylist.id, 1, 500)
      if (!songsResult.success || !songsResult.data?.list) {
        toast('获取歌单歌曲失败')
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
          toast('取消喜欢成功')
          removeKgLikedSong(likeKey)
        } else {
          toast(`操作失败: ${removeResult.message}`)
        }
      } else {
        toast('未找到歌曲信息')
      }
    }
  } catch (error: any) {
    toast(`操作失败: ${error.message}`)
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
      toast('请先设置网-易-云 Cookie')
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
          toast('操作成功！')
        } else {
          global.list_event.daily_rec_music_replace(musicInfo.id, null)
          toast('操作成功！')
        }
      } else {
        toast('操作失败')
      }
    } catch (error: any) {
      toast(`操作失败: ${error.message}`)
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
