import listState from '@/store/list/state'
import { getListMusics } from '@/core/list'
import { getWebDAVConfig } from '@/core/webdavMusic/drive'
import { getOneDriveConfig } from '@/core/oneDrive/drive'
import { loadLibraryFromCache } from '@/screens/Home/Views/LocalMusic/store'
import type { LocalSong } from '@/screens/Home/Views/LocalMusic/types'
import zhCN from '@/lang/zh-cn.json'
import { SETTING_SEARCH_MAP } from './settingSearchIndex'

export type ContextSearchScope = 'online' | 'mylist' | 'local' | 'webdav' | 'onedrive' | 'setting'

export type GroupId = 'play' | 'basic' | 'content' | 'lyric' | 'theme' | 'data' | 'about'

export type ContextSearchResult =
  | {
      key: string
      kind: 'mylist-song'
      title: string
      subtitle: string
      image?: string | null
      listId: string
      index: number
    }
  | {
      key: string
      kind: 'local-song'
      title: string
      subtitle: string
      image?: string | null
      song: LocalSong
      index: number
      songs: LocalSong[]
    }
  | {
      key: string
      kind: 'local-folder' | 'local-album' | 'local-artist'
      title: string
      subtitle: string
      value: string
    }
  | {
      key: string
      kind: 'webdav-song'
      title: string
      subtitle: string
      image?: string | null
      songs: LX.WebDAV.MusicInfo[]
      index: number
    }
  | {
      key: string
      kind: 'onedrive-song'
      title: string
      subtitle: string
      image?: string | null
      songs: LX.OneDrive.MusicInfo[]
      index: number
    }
  | {
      key: string
      kind: 'setting'
      title: string
      subtitle: string
      groupId: string
    }

const normalize = (value: string | null | undefined) => (value ?? '').trim().toLocaleLowerCase()
const matches = (query: string, values: Array<string | null | undefined>) =>
  values.some((value) => normalize(value).includes(query))

// 这里保留该分组只是为了让主题相关设置项还能被搜到 —— `ContextSearchManager` 见到
// `groupId === 'theme'` 会直接 `setNavActiveId('nav_theme')`，不走 `openSettingGroup`。
// 桌面歌词**没有**跟着走：它是设置页里的 `lyric` 分组，照常走 `openSettingGroup`。
const SETTING_GROUPS = [
  {
    groupId: 'basic',
    title: '基础设置',
    subtitle: '应用启动、布局、语言与基础操作',
    keywords: '启动 布局 语言 字体 横屏 导航 基础',
  },
  {
    groupId: 'play',
    title: '播放设置',
    subtitle: '播放、播放器布局、音源与声音效果',
    keywords: '播放 音质 音源 均衡器 音效 失败策略 歌词 逐字',
  },
  {
    groupId: 'content',
    title: '搜索与列表',
    subtitle: '搜索内容与管理播放列表',
    keywords: '搜索 歌单 列表 收藏 标签 排序',
  },
  {
    groupId: 'lyric',
    title: '桌面歌词',
    subtitle: '桌面歌词的显示、样式与对齐',
    keywords: '桌面歌词 歌词 字号 透明度 对齐 主题 行数 宽度',
  },
  {
    groupId: 'theme',
    title: '主题管理',
    subtitle: '主题、背景与界面外观',
    keywords: '主题 背景 图片 透明度 颜色 字体 外观 深色',
  },
  {
    groupId: 'data',
    title: '数据管理',
    subtitle: '备份、同步、缓存、日志与内容规则',
    keywords: '备份 恢复 同步 WebDAV 数据 导入 导出 缓存 日志',
  },
  {
    groupId: 'about',
    title: '应用信息',
    subtitle: '软件更新、版本与项目介绍',
    keywords: '版本 更新 关于 项目',
  },
] as const

const SETTING_INDEX = Object.entries(SETTING_SEARCH_MAP)
  .map(([key, groupId]) => {
    const label = (zhCN as Record<string, unknown>)[key]
    return typeof label === 'string' && label.length < 80 ? { key, label, groupId } : null
  })
  .filter((item): item is { key: string; label: string; groupId: GroupId } => item !== null)

export const getSearchScope = (navId: string): ContextSearchScope => {
  if (navId === 'nav_love') return 'mylist'
  if (navId === 'nav_local_music') return 'local'
  if (navId === 'nav_webdav') return 'webdav'
  if (navId === 'nav_onedrive') return 'onedrive'
  if (navId === 'nav_setting') return 'setting'
  return 'online'
}

export const getSearchPlaceholder = (scope: ContextSearchScope) => {
  switch (scope) {
    case 'mylist':
      return '搜索歌单内的歌曲'
    case 'local':
      return '搜索本地歌曲信息'
    case 'webdav':
      return '搜索 WebDAV 歌曲'
    case 'onedrive':
      return '搜索 OneDrive 歌曲'
    case 'setting':
      return '搜索某个设置'
    default:
      return '搜索歌曲'
  }
}

export const searchContext = async (
  scope: Exclude<ContextSearchScope, 'online'>,
  rawQuery: string
): Promise<ContextSearchResult[]> => {
  const query = normalize(rawQuery)
  if (!query) return []

  if (scope === 'mylist') {
    const results: ContextSearchResult[] = []
    /*
      ⚠️ 2026-11-05 修「搜所有歌单里的歌却一条都没有」：
      原实现是 `Promise.all` + 直接读 `song.meta.albumName` / `song.alias`。
      1) 只要**任意一个**歌单读失败（未初始化 / 数据损坏），`Promise.all` 整体 reject，
         `searchContext` 直接抛错 ⇒ 弹层拿不到结果，看起来就是「没有找到匹配内容」；
      2) `song.meta` 缺失会抛 TypeError；`song.alias` 是 `string[]` 时 `normalize()` 会在 `.trim()` 上炸。
      现在：逐个歌单各自 try/catch + `allSettled`，字段全部可空，alias 数组先 join。
    */
    const perList = await Promise.allSettled(
      listState.allList.map(async (listInfo) => {
        const songs = await getListMusics(listInfo.id)
        const hits: ContextSearchResult[] = []
        songs.forEach((song, index) => {
          const alias = Array.isArray(song.alias) ? song.alias.join(' ') : (song.alias ?? '')
          if (!matches(query, [song.name, song.singer, song.meta?.albumName, alias])) return
          hits.push({
            key: `${listInfo.id}_${index}_${song.id}`,
            kind: 'mylist-song',
            title: song.name,
            subtitle: `${song.singer || '未知歌手'} · ${listInfo.name} · 第 ${index + 1} 首`,
            image: song.meta?.picUrl,
            listId: listInfo.id,
            index,
          })
        })
        return hits
      })
    )
    perList.forEach((item) => {
      if (item.status === 'fulfilled') results.push(...item.value)
    })
    return results
  }

  if (scope === 'local') {
    const library = await loadLibraryFromCache()
    if (!library) return []
    const results: ContextSearchResult[] = []
    library.songs.forEach((song, index) => {
      if (!matches(query, [song.name, song.singer, song.album, song.folder, song.path])) return
      results.push({
        key: `song_${song.id}`,
        kind: 'local-song',
        title: song.name,
        subtitle: `${song.singer || '未知歌手'} · ${song.album || '未知专辑'}`,
        image: song.picUrl,
        song,
        index,
        songs: library.songs,
      })
    })
    library.folders.forEach((folder) => {
      if (!matches(query, [folder.name, folder.path])) return
      results.push({
        key: `folder_${folder.path}`,
        kind: 'local-folder',
        title: folder.name,
        subtitle: `文件夹 · ${folder.songCount} 首`,
        value: folder.name,
      })
    })
    library.albums.forEach((album) => {
      if (!matches(query, [album.name, album.artist])) return
      results.push({
        key: `album_${album.key}`,
        kind: 'local-album',
        title: album.name,
        subtitle: `专辑 · ${album.artist || '未知歌手'} · ${album.songCount} 首`,
        value: album.name,
      })
    })
    library.artists.forEach((artist) => {
      if (!matches(query, [artist.name])) return
      results.push({
        key: `artist_${artist.name}`,
        kind: 'local-artist',
        title: artist.name,
        subtitle: `歌手 · ${artist.albumCount} 张专辑 · ${artist.songCount} 首`,
        value: artist.name,
      })
    })
    return results
  }

  if (scope === 'webdav') {
    const songs = (await getWebDAVConfig()).songs ?? []
    return songs.flatMap((song, index) =>
      matches(query, [
        song.name,
        song.singer,
        song.meta.albumName,
        song.meta.fileName,
        song.meta.filePath,
      ])
        ? [
            {
              key: `webdav_${song.id}`,
              kind: 'webdav-song' as const,
              title: song.name,
              subtitle: `${song.singer || '未知歌手'} · ${song.meta.filePath}`,
              image: song.meta.picUrl,
              songs,
              index,
            },
          ]
        : []
    )
  }

  if (scope === 'onedrive') {
    const songs = (await getOneDriveConfig()).songs ?? []
    return songs.flatMap((song, index) =>
      matches(query, [
        song.name,
        song.singer,
        song.meta.albumName,
        song.meta.fileName,
        song.meta.filePath,
      ])
        ? [
            {
              key: `onedrive_${song.id}`,
              kind: 'onedrive-song' as const,
              title: song.name,
              subtitle: `${song.singer || '未知歌手'} · ${song.meta.filePath}`,
              image: song.meta.picUrl,
              songs,
              index,
            },
          ]
        : []
    )
  }

  const specificResults: ContextSearchResult[] = SETTING_INDEX.flatMap((item) =>
    matches(query, [item.label, item.key.replaceAll('_', ' ')])
      ? [
          {
            key: `setting_${item.key}`,
            kind: 'setting' as const,
            title: item.label,
            subtitle: `位于${SETTING_GROUPS.find((group) => group.groupId === item.groupId)?.title ?? '设置'}`,
            groupId: item.groupId,
          },
        ]
      : []
  )
  if (specificResults.length) return specificResults
  return SETTING_GROUPS.flatMap((item) =>
    matches(query, [item.title, item.subtitle, item.keywords])
      ? [
          {
            key: `setting_group_${item.groupId}`,
            kind: 'setting' as const,
            title: item.title,
            subtitle: item.subtitle,
            groupId: item.groupId,
          },
        ]
      : []
  )
}
