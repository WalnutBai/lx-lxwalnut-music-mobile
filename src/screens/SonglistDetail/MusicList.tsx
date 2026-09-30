  import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import OnlineList, { type OnlineListType, type OnlineListProps } from '@/components/OnlineList'
import {
  clearListDetail,
  getListDetail,
  getListDetailAll,
  setListDetail,
  setListDetailInfo,
} from '@/core/songlist'
import songlistState from '@/store/songlist/state'
import { handlePlay } from './listAction'
import { useListInfo } from './state'
import { DetailInfo } from '@/screens/SonglistDetail/Header.tsx'
import playerState from '@/store/player/state'
import { LIST_IDS } from '@/config/constant'
import listState from '@/store/list/state'
import { getListMusics } from '@/core/list'
import { playList } from '@/core/player/player'
import txUserApi from '@/utils/musicSdk/tx/user'
import { log } from '@/utils/log'
import { logListHead } from '@/utils/debugLog'
import * as playlistService from '@/core/xiaomusic/xiaomiPlaylistService'
import { toast } from '@/utils/tools'
import { filterOnlineList } from '@/utils/listSearch'

export interface MusicListProps {
  componentId: string
  isCreator: boolean
  onListUpdate: OnlineListProps['onListUpdate']
  playingId: string | null
  searchText: string
  isFuzzySearch: boolean
  onMultiSelectModeChange?: OnlineListProps['onMultiSelectModeChange']
  onSelectAllChange?: OnlineListProps['onSelectAllChange']
  hideMultipleModeBar?: boolean
  /** 歌单详情头部（一体滚动）：作为列表的第一项，随列表一起滚走 */
  ListHeaderComponent?: OnlineListProps['ListHeaderComponent']
  /** 本地数据模式（我的列表-收藏歌单）：数据由入口预置的本地副本提供，禁止任何在线拉取覆写 */
  useLocalData?: boolean
}

export interface MusicListType {
  loadList: (source: LX.OnlineSource, listId: string, isRefresh?: boolean) => Promise<DetailInfo>
  /** 本地数据模式：直接展示传入的本地副本（不发起任何在线请求），并置 end 阻止在线分页 */
  loadLocalList: (musics: LX.Music.MusicInfoOnline[]) => DetailInfo
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void
  /** 回到列表顶部（头部内的搜索栏展开时需要） */
  scrollToTop: (animated?: boolean) => void
  addSongToList: (rawSong: any) => void
  exitMultiSelectMode: () => void
  /** 进入多选模式（页面头部「批量操作」按钮入口） */
  enterMultiSelectMode: () => void
  switchSelectMode: (mode: 'single' | 'range') => void
  selectAll: (isAll: boolean) => void
  batchDownload: () => void
}

export default forwardRef<MusicListType, MusicListProps>(
  ({ componentId, isCreator, playingId, searchText, isFuzzySearch, onMultiSelectModeChange, onSelectAllChange, hideMultipleModeBar, ListHeaderComponent, useLocalData }, ref) => {
    const listRef = useRef<OnlineListType>(null)
    const isUnmountedRef = useRef(false)
    const info = useListInfo()
    const [txIsUserCreated, setTxIsUserCreated] = useState(false)
    const [kgIsUserCreated, setKgIsUserCreated] = useState(false)
    const fullListRef = useRef<LX.Music.MusicInfoOnline[]>([])

    const filterList = filterOnlineList

    useEffect(() => {
      if (fullListRef.current.length > 0) {
        const filtered = searchText.trim()
          ? filterList(fullListRef.current, searchText, isFuzzySearch)
          : fullListRef.current
        listRef.current?.setList(filtered)
      }
    }, [searchText, isFuzzySearch, filterList])

    useEffect(() => {
      if (info.source === 'tx') {
        txUserApi
          .getUserPlaylists()
          .then((playlists) => {
            const targetPlaylist = playlists.find((p: any) => String(p.id) === String(info.id))
            if (targetPlaylist && !targetPlaylist.isCollected) {
              setTxIsUserCreated(true)
            } else {
              setTxIsUserCreated(false)
            }
          })
          .catch(() => {
            setTxIsUserCreated(false)
          })
      } else {
        setTxIsUserCreated(false)
      }
    }, [info.source, info.id])

    useEffect(() => {
      if (info.source === 'kg') {
        setKgIsUserCreated(true)
      } else {
        setKgIsUserCreated(false)
      }
    }, [info.source, info.id])

    const finalIsCreator =
      info.source === 'tx' ? txIsUserCreated : info.source === 'kg' ? kgIsUserCreated : isCreator

    useEffect(() => {
      const handleJumpPosition = () => {
        let listId = playerState.playMusicInfo.listId
        if (listId === LIST_IDS.TEMP) listId = listState.tempListMeta.id
        if (listId !== `${info.source}__${info.id}`) return

        const musicInfo = playerState.playMusicInfo.musicInfo
        if (musicInfo) {
          const currentList = songlistState.listDetailInfo.list
          const index = currentList.findIndex((m) => m.id === musicInfo.id)
          if (index > -1) {
            listRef.current?.scrollToInfo(musicInfo as LX.Music.MusicInfoOnline)
          } else {
            const currentListId = `${info.source}__${info.id}`
            if (listId === currentListId) {
              void getListMusics(LIST_IDS.TEMP).then((fullList) => {
                if (fullList.length > currentList.length) {
                  const castedList = fullList as LX.Music.MusicInfoOnline[]
                  if (
                    castedList.length &&
                    currentList.length &&
                    castedList[0].id === currentList[0].id
                  ) {
                    songlistState.listDetailInfo.list = castedList
                    fullListRef.current = castedList
                    setTimeout(() => {
                      listRef.current?.scrollToInfo(musicInfo as LX.Music.MusicInfoOnline)
                    }, 200)
                  }
                }
              })
            }
          }
        }
      }

      global.app_event.on('jumpListPosition', handleJumpPosition)
      return () => {
        global.app_event.off('jumpListPosition', handleJumpPosition)
      }
    }, [info.id, info.source])

    // 从 loadList 闭包提升到组件级：loadList 与 loadLocalList（本地数据模式）共用。
    // total 在调用时从 store 读取（store 对象引用稳定，字段由入口预置 / 拉取结果覆写）。
    const createDetailInfo = useCallback(
      (detail: typeof songlistState.listDetailInfo.info): DetailInfo => {
        // 封面唯一真相 = 本页 store 的 info.img（列表项 / 收藏入口，可能晚到）
        // 与详情接口 detail.img 取「首真值优先、空不覆盖」。列表项兜底由页面级
        // 异步 effect（info.img 到达时补入）负责，不再单独传 listItemImg。
        const imgUrl = info.img || detail.img || ''
        return {
          name: (info.name || detail.name) ?? '',
          desc: detail.desc || info.desc || '',
          playCount: info.play_count ?? detail.play_count ?? '',
          imgUrl,
          userId: info.userId || detail.userId,
          total: songlistState.listDetailInfo.total,
        // 发布者：五平台歌单详情接口都已在 info.author 返回，这里只是把它透传给头部
        author: detail.author || '',
        // 发布者头像：可能为空串（该平台/该接口没有头像字段），头部据此决定是否渲染头像
        authorAvatar: detail.authorAvatar || '',
        }
      },
      [info]
    )

    useImperativeHandle(
      ref,
      () => ({
        async loadList(source, id, isRefresh = false) {
          const listDetailInfo = songlistState.listDetailInfo

          // ⚠️ 缓存命中判断必须在 clearListDetail() 之前。
          // clearListDetail() 会把 listDetailInfo.id 清成 ''，放在判断之前会让
          // 下面的 id === id 永远为假 → 缓存分支成为死代码 → 每次打开同一个歌单
          // 都重新整表请求（大歌单 = 重新串行拉 155 页）。2026-09-15 定位。
          if (
            !isRefresh &&
            listDetailInfo.id === id &&
            listDetailInfo.source === source &&
            listDetailInfo.list.length
          ) {
            // 排序取证：打开歌单时**没发 HTTP**，直接复用 store 里那份列表 ——
            // 若「重启前/重启后」顺序不同，就是这一分支拿到了旧顺序（与上游返回对照）。
            logListHead(
              'loadList 命中store缓存(展示顺序)',
              listDetailInfo.list,
              `source=${source} id=${id} isRefresh=${isRefresh}`
            )
            requestAnimationFrame(() => {
              fullListRef.current = listDetailInfo.list
              listRef.current?.setList(listDetailInfo.list)
            })
            return Promise.resolve(createDetailInfo(listDetailInfo.info))
          }

          listRef.current?.setStatus('loading')
          const page = 1
          setListDetailInfo(info.source, info.id)
          return getListDetail(id, source, page, isRefresh)
            .then((listDetail) => {
              const result = setListDetail(listDetail, id, page)
              const detailInfoResult = createDetailInfo(result.info)
              if (isUnmountedRef.current) return detailInfoResult
              const filtered = searchText.trim() ? filterList(result.list, searchText) : result.list
              requestAnimationFrame(() => {
                fullListRef.current = result.list
                listRef.current?.setList(filtered)
                listRef.current?.setStatus(
                  songlistState.listDetailInfo.maxPage <= page ? 'end' : 'idle'
                )
              })
              return createDetailInfo(result.info)
            })
            .catch((err) => {
              if (global.lx.isEnableLog)
                log.error(
                  `SEARCH list_load_failed source=${source} listId=${id} page=${page} stage=fetch_page reason=${err?.message ?? 'unknown'}`
                )
              // 不受门控：这里是「打开歌单 → 加载失败」的第一现场
              console.error(
                `[歌单详情页 ✗] loadList 失败 source=${source} id=${id} isRefresh=${isRefresh}：name=${
                  err?.name
                } message=${err?.message} stack=${err?.stack}`,
                err instanceof Error ? err.message : err
              )
              if (songlistState.listDetailInfo.list.length && page === 1) clearListDetail()
              listRef.current?.setStatus('error')
              throw err
            })
        },
        loadLocalList(musics) {
          const listDetailInfo = songlistState.listDetailInfo
          // 诊断：真正喂给列表组件的数据内容与 store 槽位状态
          logListHead(
            'loadLocalList feed',
            musics,
            `store.id=${listDetailInfo.id} store.total=${listDetailInfo.total}`
          )
          fullListRef.current = musics
          const filtered = searchText.trim() ? filterList(musics, searchText, isFuzzySearch) : musics
          listRef.current?.setList(filtered)
          // 本地副本是整表：置 end 阻止加载更多 / 页脚重试触发在线分页
          // （List.tsx 仅在 idle 态才会触发 onLoadMore）；下拉刷新由 handleRefresh 的 useLocalData 门控拦截。
          listRef.current?.setStatus('end')
          return createDetailInfo(listDetailInfo.info)
        },
        scrollToInfo(targetInfo) {
          const currentList = songlistState.listDetailInfo.list
          if (currentList.some((s) => s.id === targetInfo.id)) {
            listRef.current?.scrollToInfo(targetInfo)
            return
          }

          const currentListId = `${songlistState.listDetailInfo.source}__${songlistState.listDetailInfo.id}`
          let playingListId = playerState.playMusicInfo.listId
          if (playingListId === LIST_IDS.TEMP) playingListId = listState.tempListMeta.id

          if (playingListId === currentListId) {
            void getListMusics(LIST_IDS.TEMP).then((fullList) => {
              const castedList = fullList as LX.Music.MusicInfoOnline[]
              if (castedList.some((s) => s.id === targetInfo.id)) {
                songlistState.listDetailInfo.list = castedList
                fullListRef.current = castedList
                const filtered = filterList(castedList, searchText)
                listRef.current?.setList(filtered)
                setTimeout(() => {
                  listRef.current?.scrollToInfo(targetInfo)
                }, 200)
              }
            })
          }
        },
        scrollToTop(animated = false) {
          listRef.current?.scrollToTop(animated)
        },
        addSongToList(rawSong: any) {
          const { decodeName } = require('@/utils/index')
          const song: LX.Music.MusicInfoOnline = {
            id: `kg__${rawSong.hash || rawSong.audio_id}`,
            name: decodeName(rawSong.name || rawSong.songname || '').replace(/\.mp3$/i, ''),
            singer: decodeName(
              rawSong.singerinfo?.map((s: any) => s.name).join('、') || rawSong.singername || ''
            ),
            albumName: decodeName(rawSong.album_name || ''),
            albumId: String(rawSong.album_id || ''),
            songmid: String(rawSong.audio_id || rawSong.hash || ''),
            source: 'kg',
            interval: rawSong.duration ? rawSong.duration + 's' : '',
            img: rawSong.cover ? rawSong.cover.replace('{size}', '400') : '',
            hash: rawSong.hash || '',
            mixsongid: rawSong.mixsongid || 0,
            fileId: rawSong.fileid || 0,
          } as any
          const currentList = [...songlistState.listDetailInfo.list]
          if (!currentList.some((s) => s.id === song.id)) {
            currentList.push(song)
            songlistState.listDetailInfo.list = currentList
            songlistState.listDetailInfo.total = currentList.length
            fullListRef.current = currentList
            const filtered = filterList(currentList, searchText)
            listRef.current?.setList(filtered)
          }
        },
        exitMultiSelectMode() {
          listRef.current?.exitMultiSelectMode()
        },
        enterMultiSelectMode() {
          listRef.current?.enterMultiSelectMode()
        },
        switchSelectMode(mode) {
          listRef.current?.switchSelectMode(mode)
        },
        selectAll(isAll) {
          listRef.current?.selectAll(isAll)
        },
        batchDownload() {
          listRef.current?.batchDownload()
        },
      }),
      [info.source, info.id, searchText, isFuzzySearch]
    )

    useEffect(() => {
      isUnmountedRef.current = false
      return () => {
        isUnmountedRef.current = true
      }
    }, [])

    const handlePlayList: OnlineListProps['onPlayList'] = (index) => {
      const listDetailInfo = songlistState.listDetailInfo
      // ⚠️ 搜索过滤后：当前显示列表（listDetailInfo.list）是被 filterOnlineList 过滤出的子集，
      // 而 onPlayList 的 index 是这个「过滤子集」里的位置。若直接拿该 index 去索引全量列表，
      // 会播到全量列表同位置的另一首（点 A 播 B）：
      //   - 本地模式 playList(localId, index) 走存储全量列表；
      //   - 在线模式 handlePlay 内部 getListDetailAll 会用完整歌单覆盖临时歌单、播放索引不变。
      // 按点击歌曲 id 反查其在全量列表（fullListRef）中的真实位置，使「立即播放」与
      // 「后续完整歌单覆盖」都指向同一首。2026-09-29 修复。
      const clicked = listDetailInfo.list[index]
      const fullList = fullListRef.current
      const fullIndex = clicked ? fullList.findIndex((m) => m.id === clicked.id) : -1
      const playIndex = fullIndex > -1 ? fullIndex : index
      console.log(
        `[歌单详情页][播放映射] search=${searchText.trim() ? 'Y' : 'N'} clickedIndex=${index} clicked="${clicked?.name}" fullIndex=${fullIndex} playIndex=${playIndex}`,
      )

      // 本地数据模式（链接导入歌单）：与本地列表一致，直接按本地列表 id 播放（含手动添加的歌）。
      // 绝不能走 handlePlay —— 它会把本地列表 id 当在线 pid 去 getListDetailAll 拉「完整歌单」
      //（必然失败，日志表现为 reqCode=10004），成功时还会把播放队列整个替换成在线表，
      // 与界面上的本地副本错位（点击 A 歌播出 B 歌）。2026-09-24 修复。
      if (useLocalData) {
        void playList(listDetailInfo.id, playIndex)
        return
      }
      void handlePlay(
        listDetailInfo.id,
        listDetailInfo.source,
        fullList.length ? fullList : listDetailInfo.list,
        playIndex,
      )
    }

    const handleRefresh: OnlineListProps['onRefresh'] = () => {
      // 本地数据模式（收藏歌单）：下拉刷新不发在线请求 —— 在线重拉会覆写本地副本，
      // 把用户手动加入的歌冲掉。更新歌单走「我的列表」的更新入口（先拉取成功才覆写）。
      if (useLocalData) return
      const page = 1
      listRef.current?.setStatus('refreshing')
      // ⚠️ 拉取用的 source/id 只能取本页自己的 `info`，**绝不能读 `songlistState.listDetailInfo`**。
      //    那是个全局共享槽位，一旦被别的歌单的失败路径 `clearListDetail()` 重置回默认值
      //    （`source:'kw'` / `id:''`，见 `store/songlist/state.ts` 与 `store/songlist/action.ts`），
      //    这里就会向酷我发一个 **pid 为空** 的请求，拿回 0 首再把空结果写回 store ⇒ 页面永久空。
      //    2026-09-19 由真机日志 `[歌单详情] 发起拉取 source=kw id=` 定位。
      const source = info.source
      const id = info.id
      console.log(`[歌单详情页] 下拉刷新 source=${source} id=${id} page=${page}`)
      getListDetail(id, source, page, true)
        .then((listDetail) => {
          const result = setListDetail(listDetail, id, page)
          if (isUnmountedRef.current) return
          // 排序取证：下拉刷新（isRefresh=true，绕过所有缓存重拉上游）后的展示顺序
          logListHead(
            '下拉刷新完成(展示顺序)',
            result.list,
            `source=${source} id=${id} page=${page} maxPage=${result.maxPage}`
          )
          fullListRef.current = result.list
          const filtered = filterList(result.list, searchText)
          listRef.current?.setList(filtered)
          listRef.current?.setStatus(result.maxPage <= page ? 'end' : 'idle')
        })
        .catch((err) => {
          console.error(
            `[歌单详情页 ✗] 下拉刷新失败 id=${id} source=${source} page=${page}：name=${err?.name} message=${err?.message} stack=${err?.stack}`,
            err instanceof Error ? err.message : err
          )
          if (songlistState.listDetailInfo.list.length && page == 1) clearListDetail()
          listRef.current?.setStatus('error')
        })
    }

    const handleLoadMore: OnlineListProps['onLoadMore'] = () => {
      // 本地数据模式：本地副本是整表没有更多页（loadLocalList 已置 end），再拦一道防在线分页覆写本地数据。
      if (useLocalData) return
      listRef.current?.setStatus('loading')
      // ⚠️ 同一个坑的第二处（也是真机日志里真正被打中的那一处）：
      //    错误态页脚「加载失败😥，点击尝试重新加载」的 onPress 直接调的就是这个
      //    `onLoadMore`（见 `components/OnlineList/List.tsx` 的 Footer）。若这里读全局 store，
      //    重试会打到 `kw` + 空 id 上，永远拿 0 首，页面再也回不来。
      //    ⇒ 源/id 一律取本页 `info`；页码要额外确认「store 里存的确实是这张歌单」，
      //      否则按第一页整页重载处理。2026-09-19 定位。
      const source = info.source
      const id = info.id
      const storeIsThisList =
        songlistState.listDetailInfo.source === source && songlistState.listDetailInfo.id === id
      const loadedCount = storeIsThisList ? songlistState.listDetailInfo.list.length : 0
      const page = loadedCount ? songlistState.listDetailInfo.page + 1 : 1
      console.log(
        `[歌单详情页] 加载更多/重试 source=${source} id=${id} page=${page} 已加载=${loadedCount} storeIsThisList=${storeIsThisList}`
      )
      getListDetail(id, source, page)
        .then((listDetail) => {
          const result = setListDetail(listDetail, id, page)
          if (isUnmountedRef.current) return
          // page === 1 是「首屏 / 重试整页重载」⇒ 直接替换；翻页才追加并按 ID 去重
          if (page === 1) {
            fullListRef.current = [...result.list]
          } else {
            const existingIds = new Set(fullListRef.current.map((m) => m.id))
            const newSongs = result.list.filter((m) => !existingIds.has(m.id))
            fullListRef.current = [...fullListRef.current, ...newSongs]
          }
          // 同步更新列表显示
          const filtered = searchText.trim()
            ? filterList(fullListRef.current, searchText)
            : fullListRef.current
          // 排序取证：加载更多（翻页追加 + 按 id 去重）之后的展示顺序
          logListHead(
            '加载更多完成(展示顺序)',
            fullListRef.current,
            `source=${source} id=${id} page=${page} maxPage=${result.maxPage}`
          )
          listRef.current?.setList(filtered)
          listRef.current?.setStatus(result.maxPage <= page ? 'end' : 'idle')
        })
        .catch((err) => {
          console.error(
            `[歌单详情页 ✗] 加载更多/重试失败 id=${id} source=${source} page=${page} 已加载=${
              fullListRef.current.length
            }：name=${err?.name} message=${err?.message} stack=${err?.stack}`,
            err instanceof Error ? err.message : err
          )
          if (songlistState.listDetailInfo.list.length && page == 1) clearListDetail()
          listRef.current?.setStatus('error')
        })
    }

    const handleListUpdate = useCallback((newList: LX.Music.MusicInfoOnline[]) => {
      if (isUnmountedRef.current) return
      songlistState.listDetailInfo.list = newList
    }, [])

    const handlePushToXiaomi = useCallback(
      async (selectInfo: { musicInfo: LX.Music.MusicInfoOnline; index: number }) => {
        toast('正在获取完整歌单...')
        try {
          const fullList = await getListDetailAll(info.source, info.id)
          if (!fullList.length) {
            toast('歌单为空')
            return
          }
          console.log(
            `[推送小爱] (歌单详情) 完整歌曲数: ${fullList.length}, 点击索引: ${selectInfo.index}, 列表:`,
            fullList.map((s) => s.name)
          )
          playlistService.pushPlaylist(fullList, '', selectInfo.index)
          toast(global.i18n.t('xiaomusic_pushed_playlist', { n: fullList.length }))
        } catch (err: any) {
          toast('获取完整歌单失败: ' + (err?.message || String(err)))
        }
      },
      [info.source, info.id]
    )

    return (
      <OnlineList
        componentId={componentId}
        ref={listRef}
        onPlayList={handlePlayList}
        onRefresh={handleRefresh}
        onLoadMore={handleLoadMore}
        onListUpdate={handleListUpdate}
        listId={`${info.source}__${info.id}`}
        isCreator={finalIsCreator}
        playingId={playingId}
        onPushToXiaomi={handlePushToXiaomi}
        useLocalData={useLocalData}
        onMultiSelectModeChange={onMultiSelectModeChange}
        onSelectAllChange={onSelectAllChange}
        hideMultipleModeBar={hideMultipleModeBar}
        ListHeaderComponent={ListHeaderComponent}
      />
    )
  }
)
