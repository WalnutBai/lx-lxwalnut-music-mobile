import listState from '@/store/list/state'
import { getListMusics } from '@/core/list'
import { getWebDAVConfig } from '@/core/webdavMusic/drive'
import { getOneDriveConfig } from '@/core/oneDrive/drive'
import { loadLibraryFromCache } from '@/screens/Home/Views/LocalMusic/store'
import type { LocalSong } from '@/screens/Home/Views/LocalMusic/types'
import zhCN from '@/lang/zh-cn.json'
import { SETTING_SEARCH_MAP } from './settingSearchIndex'

export type ContextSearchScope = 'online' | 'mylist' | 'local' | 'webdav' | 'onedrive' | 'setting'

/** 设置所属分组的标识（与 Vertical/Main.tsx 的 GROUPS 一一对应） */
export type GroupId = 'play' | 'platform' | 'basic' | 'content' | 'theme' | 'download' | 'data' | 'about'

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

// 组表必须与 Vertical/Main.tsx 的 GROUPS（openSettingGroup 校验用的真实 8 组）一一对应，
// 否则搜索结果点击时 groupId 校验不过，设置页不会跳转。
const SETTING_GROUPS = [
  {
    groupId: 'platform',
    title: '平台设置',
    subtitle: '网易、QQ、酷狗账号与接口配置',
    keywords: '平台 账号 登录 网易 QQ 酷狗 小米 Cookie 接口',
  },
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
    groupId: 'theme',
    title: '主题与布局',
    subtitle: '主题、背景、界面外观与桌面歌词',
    keywords: '主题 背景 图片 透明度 颜色 字体 外观 桌面歌词',
  },
  {
    groupId: 'download',
    title: '下载管理',
    subtitle: '下载任务、音质与文件处理',
    keywords: '下载 路径 文件名 音质 并发',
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

/**
 * 设置搜索索引（SETTING_INDEX）直接来自 `settingSearchIndex.ts` 的权威映射：
 * 该映射由脚本扫描「真实渲染的设置组件树」生成，每个键都对应一个实际可打开的设置项，
 * 并精确归属到它所在的设置分组（与 Vertical/Main.tsx 的 GROUPS 一致）。
 *
 * 这样做彻底取代了原先「按 i18n key 前缀猜分组 + 一堆特例覆盖」的脆弱逻辑：
 * 之前大量键（状态文案、已移除的死键、被错误移动的键）会被搜到，且分组常猜错。
 * 现在只有真正存在的设置能被搜到，且「位于X组」与点击跳转的 groupId 完全一致。
 *
 * 注意：新增/改名/移动设置后，需重跑 `.tmp/gen-setting-v3.js` 重新生成 `settingSearchIndex.ts`。
 */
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
    await Promise.all(
      listState.allList.map(async (listInfo) => {
        const songs = await getListMusics(listInfo.id)
        songs.forEach((song, index) => {
          if (!matches(query, [song.name, song.singer, song.meta.albumName, song.alias])) return
          results.push({
            key: `${listInfo.id}_${index}_${song.id}`,
            kind: 'mylist-song',
            title: song.name,
            subtitle: `${song.singer || '未知歌手'} · ${listInfo.name} · 第 ${index + 1} 首`,
            image: song.meta.picUrl,
            listId: listInfo.id,
            index,
          })
        })
      })
    )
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
