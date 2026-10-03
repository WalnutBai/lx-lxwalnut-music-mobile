import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FlatList,
  Keyboard,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  type ListRenderItem,
} from 'react-native'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useTheme } from '@/store/theme/hook'
import { confirmDialog, createStyle, toast } from '@/utils/tools'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
import { LIST_IDS, LIST_ITEM_HEIGHT } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { scaleSizeH } from '@/utils/pixelRatio'
import { overwriteListMusics } from '@/core/list'
import { playList } from '@/core/player/player'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { usePlayMusicInfo } from '@/store/player/hook'
import playerState from '@/store/player/state'
import {
  getWebDAVConfig,
  listWebDAVFolders,
  saveWebDAVFilterPath,
  saveWebDAVSelectedFolder,
  scanWebDAVSongs,
  updateWebDAVMusicMeta,
} from '@/core/webdavMusic/drive'
import { getPicPath } from '@/core/music'
import settingState from '@/store/setting/state'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import WebDAVListMenu, {
  type WebDAVListMenuType,
  type SelectInfo as WebDAVSelectInfo,
} from './WebDAVListMenu'
import MetadataEditModal from '@/components/MetadataEditModal'
import {
  handleWebDAVDownload,
  handleWebDAVBatchDownload,
  handleFetchWebDAVPicFromOnline,
  handleWebDAVRemove,
} from './WebDAVListAction'
import MultipleModeBar, { type MultipleModeBarType } from '@/components/OnlineList/MultipleModeBar'
import { readMetadata, readPic } from '@/utils/localMediaMetadata'
import WebDavDirPicker, {
  type WebDavDirPickerType,
} from '@/screens/Home/Views/Setting/settings/Sync/WebDavDirPicker'
import DriveSwitcher from '../DriveSwitcher'
import { useHorizontalMode } from '@/utils/hooks'

type ActiveTab = 'config' | 'list' | 'folders'
const ITEM_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

const TabButton = ({
  label,
  tab,
  activeTab,
  onPress,
  pill,
}: {
  label: string
  tab: ActiveTab
  activeTab: ActiveTab
  onPress: () => void
  /** 搜索页同款嵌套胶囊模式（仅样式四乐库传入） */
  pill?: boolean
}) => {
  const theme = useTheme()
  if (pill) {
    return (
      <TouchableOpacity style={pillStyles.item} activeOpacity={0.75} onPress={onPress}>
        <View
          style={[
            pillStyles.itemPill,
            {
              // ⚠️ 未选中必须显式 transparent：RN Android 动态首设背景会重建无圆角 drawable
              backgroundColor: activeTab === tab ? theme['c-content-background'] : 'transparent',
            },
          ]}
        >
          <Text
            size={13}
            numberOfLines={1}
            color={activeTab === tab ? theme['c-font'] : theme['c-font-label']}
          >
            {label}
          </Text>
        </View>
      </TouchableOpacity>
    )
  }
  return (
    <TouchableOpacity style={styles.tab} onPress={onPress}>
      <Text
        style={{
          ...styles.tabText,
          borderBottomColor: activeTab === tab ? theme['c-primary-font-active'] : 'transparent',
        }}
        color={activeTab === tab ? theme['c-primary-font'] : theme['c-font']}
      >
        {label}
      </Text>
    </TouchableOpacity>
  )
}

// 嵌套胶囊 Tab 样式（仅 pillTabs 模式使用）：与榜单平台胶囊同规格，显式高度防 Yoga 塌陷；
// 独立 StyleSheet（不走 createStyle，避免数值被布局缩放）。
// 胶囊内容自适应宽度、整行居中（Tab 少时不拉伸满宽）
const pillStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 38,
    borderRadius: 20,
    padding: 3,
  },
  item: {
    height: 32,
  },
  // 左右内边距必须在高亮层内部：高亮层宽=文字+左右 padding，才是两端半圆的胶囊；
  // 若 padding 在外层，高亮层宽只剩文字宽（约等于高度），17 圆角会渲染成圆球
  itemPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    paddingHorizontal: 18,
  },
})

const formatTime = (time?: number) => {
  if (!time) return ''
  return new Date(time).toLocaleString()
}

const formatBriefTime = (time?: number) => {
  if (!time) return ''
  const date = new Date(time)
  const pad = (num: number) => String(num).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const formatSize = (size?: number) => {
  if (!size) return ''
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  return `${(size / 1024 / 1024 / 1024).toFixed(1)} GB`
}

const getFolderName = (folder?: LX.WebDAV.DriveFolder | null) => folder?.path || 'WebDAV 根目录'

const SongItem = memo(
  ({
    item,
    index,
    isPlaying,
    isMultiSelect,
    isSelected,
    onPress,
    onToggleSelect,
    onLongPress,
    onShowMenu,
    width,
  }: {
    item: LX.WebDAV.MusicInfo
    index: number
    isPlaying: boolean
    isMultiSelect: boolean
    isSelected: boolean
    onPress: (musicInfo: LX.WebDAV.MusicInfo) => void
    onToggleSelect: (musicInfo: LX.WebDAV.MusicInfo, index: number) => void
    onLongPress: (musicInfo: LX.WebDAV.MusicInfo, index: number) => void
    onShowMenu: (
      item: LX.WebDAV.MusicInfo,
      index: number,
      position: { x: number; y: number; w: number; h: number }
    ) => void
    width: '50%' | '100%'
  }) => {
    const theme = useTheme()
    const moreButtonRef = useRef<TouchableOpacity>(null)
    const subText = item.singer || item.meta.filePath
    const sizeText = formatSize(item.meta.size)
    const timeText = formatBriefTime(item.meta.lastModifiedTime)
    const detailText = [sizeText, timeText].filter(Boolean).join(' · ')

    const handlePress = () => {
      if (isMultiSelect) onToggleSelect(item, index)
      else onPress(item)
    }
    const handleLongPress = () => {
      onLongPress(item, index)
    }

    const handleShowMenu = () => {
      if (moreButtonRef.current?.measure) {
        moreButtonRef.current.measure((fx, fy, width, height, px, py) => {
          onShowMenu(item, index, {
            x: Math.ceil(px),
            y: Math.ceil(py),
            w: Math.ceil(width),
            h: Math.ceil(height),
          })
        })
      }
    }

    return (
      <View
        style={{
          ...styles.songItem,
          width,
          backgroundColor:
            isSelected || isPlaying ? theme['c-primary-background-hover'] : 'transparent',
          borderLeftWidth: isSelected ? 3 : 0,
          borderLeftColor: isSelected ? theme['c-primary-font'] : 'transparent',
        }}
      >
        <TouchableOpacity
          style={styles.songItemLeft}
          onPress={handlePress}
          onLongPress={handleLongPress}
          delayLongPress={350}
        >
          <View style={styles.sn}>
            {item.meta.picUrl ? (
              <Image url={item.meta.picUrl} style={styles.albumArt} cache={false} />
            ) : (
              <View style={styles.albumArtPlaceholder} />
            )}
          </View>
          <View style={styles.itemInfo}>
            <Text color={isPlaying ? theme['c-primary-font'] : theme['c-font']} numberOfLines={1}>
              {item.name || item.meta.fileName}
            </Text>
            <View style={styles.listItemSingle}>
              <Text
                style={styles.listItemSingleText}
                size={11}
                color={isPlaying ? theme['c-primary-alpha-200'] : theme['c-500']}
                numberOfLines={1}
              >
                {subText}
              </Text>
            </View>
            {detailText ? (
              <Text
                size={10}
                color={isPlaying ? theme['c-primary-alpha-200'] : theme['c-500']}
                numberOfLines={1}
              >
                {detailText}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>
        {isMultiSelect ? (
          <TouchableOpacity
            onPress={() => onToggleSelect(item, index)}
            style={[styles.moreButton, { justifyContent: 'center', alignItems: 'center' }]}
          >
            <Icon
              name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
              style={{ color: theme['c-primary-font'] }}
              size={18}
            />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={handleShowMenu} ref={moreButtonRef} style={styles.moreButton}>
            <Icon name="dots-vertical" style={{ color: theme['c-350'] }} size={12} />
          </TouchableOpacity>
        )}
      </View>
    )
  }
)

export default memo(({ pillTabs = false }: { pillTabs?: boolean }) => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const customFontFamily = theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined
  const playMusicInfo = usePlayMusicInfo()
  const isHorizontalMode = useHorizontalMode()
  const columnCount = isHorizontalMode ? 2 : 1
  const [activeTab, setActiveTab] = useState<ActiveTab>('list')
  const [loading, setLoading] = useState(false)
  const [folderStack, setFolderStack] = useState<LX.WebDAV.DriveFolder[]>([])
  const [folders, setFolders] = useState<LX.WebDAV.DriveFolder[]>([])
  const [selectedFolder, setSelectedFolder] = useState<LX.WebDAV.DriveFolder | null>(null)
  const [songs, setSongs] = useState<LX.WebDAV.MusicInfo[]>([])
  const [scannedAt, setScannedAt] = useState<number | undefined>()
  const [filterPath, setFilterPath] = useState<string | null>(null)
  const [folderLoading, setFolderLoading] = useState(false)
  const [scanText, setScanText] = useState('')
  const [searchVisible, setSearchVisible] = useState(false)
  const [searchText, setSearchText] = useState('')
  const listRef = useRef<FlatList<LX.WebDAV.MusicInfo>>(null)
  const searchInputRef = useRef<TextInput>(null)
  const pendingJumpIdRef = useRef<string | null>(null)
  const webDAVListMenuRef = useRef<WebDAVListMenuType>(null)
  const metadataEditTypeRef = useRef<any>(null)
  const selectedMusicInfoRef = useRef<LX.WebDAV.MusicInfo | null>(null)
  const dirPickerRef = useRef<WebDavDirPickerType>(null)
  const webdavUploadPath = useSettingValue('sync.webdav.uploadPath')

  const currentFolder = folderStack.at(-1) ?? null

  const hasConfig = useMemo(() => {
    const settings = settingState.setting
    return !!(settings['sync.webdav.url'] && settings['sync.webdav.username'])
  }, [])

  const filteredSongs = useMemo(() => {
    let list = songs
    if (filterPath) {
      list = list.filter((song) => {
        const path = song.meta.remotePath
        if (!path) return false
        const lastSlashIndex = path.lastIndexOf('/')
        const folderPath = path.substring(0, lastSlashIndex) || '/'
        return folderPath === filterPath
      })
    }
    const text = searchText.trim().toLowerCase()
    if (!text) return list
    return list.filter((item) => {
      return [item.name, item.singer, item.meta.fileName, item.meta.filePath].some((value) =>
        (value ?? '').toLowerCase().includes(text)
      )
    })
  }, [searchText, songs, filterPath])

  const songFolders = useMemo(() => {
    const foldersMap = new Map<string, { name: string; path: string; count: number }>()
    songs.forEach((song) => {
      const path = song.meta.remotePath
      if (!path) return
      const lastSlashIndex = path.lastIndexOf('/')
      if (lastSlashIndex === -1) return
      const folderPath = path.substring(0, lastSlashIndex) || '/'
      const folderName = folderPath === '/' ? '根目录' : folderPath.split('/').pop() || '未知目录'

      const existing = foldersMap.get(folderPath)
      if (existing) {
        existing.count++
      } else {
        foldersMap.set(folderPath, { name: folderName, path: folderPath, count: 1 })
      }
    })
    return Array.from(foldersMap.values()).sort((a, b) => a.path.localeCompare(b.path))
  }, [songs])

  const syncSongsCover = useCallback(async (songList: LX.WebDAV.MusicInfo[]) => {
    // 自动补封面是后台行为：全程静默（该函数不弹 toast），
    // 并仿照本地音乐扫描封面按每批 5 首限流，避免一次性发起大量跨平台搜索/取图触发风控。
    const BATCH_SIZE = 5
    const results: LX.WebDAV.MusicInfo[] = []
    for (let i = 0; i < songList.length; i += BATCH_SIZE) {
      const batch = songList.slice(i, i + BATCH_SIZE)
      const batchResults = await Promise.all(
        batch.map(async (song) => {
          try {
            const picUrl = await getPicPath({
              musicInfo: song,
              isRefresh: false,
            })
            if (picUrl && picUrl !== song.meta.picUrl) {
              return {
                ...song,
                meta: {
                  ...song.meta,
                  picUrl,
                },
              }
            }
            if (!song.meta.picUrl) {
              const newPicUrl = await handleFetchWebDAVPicFromOnline(song)
              if (newPicUrl) {
                await updateWebDAVMusicMeta(song.id, { picUrl: newPicUrl })
                return {
                  ...song,
                  meta: {
                    ...song.meta,
                    picUrl: newPicUrl,
                  },
                }
              }
            }
          } catch (err) {
            // ignore
          }
          return song
        })
      )
      results.push(...batchResults)
    }
    setSongs(results)
  }, [])

  const loadConfig = useCallback(() => {
    void getWebDAVConfig().then((config) => {
      setSelectedFolder(config.selectedFolder ?? null)
      const songs = config.songs ?? []
      setSongs(songs)
      setScannedAt(config.scannedAt)
      setFilterPath(config.filterPath ?? null)
      void syncSongsCover(songs)
    })
  }, [syncSongsCover])

  const handleSetFilterPath = useCallback((path: string | null) => {
    setFilterPath(path)
    void saveWebDAVFilterPath(path)
  }, [])

  const handleRefresh = useCallback(() => {
    setLoading(true)
    setScanText('正在加载标签...')
    void Promise.all(
      songs.map(async (song) => {
        if (!song.meta.filePath) return song
        try {
          const fileMetadata = await readMetadata(song.meta.filePath).catch(() => null)
          const picPath = await readPic(song.meta.filePath).catch(() => null)
          if (fileMetadata) {
            const updates: Record<string, any> = {}
            if (fileMetadata.albumName) updates.albumName = fileMetadata.albumName
            if (fileMetadata.name && !song.name) updates.name = fileMetadata.name
            if (fileMetadata.singer && !song.singer) updates.singer = fileMetadata.singer
            if (picPath) {
              const newPicUrl = picPath.startsWith('/') ? `file://${picPath}` : picPath
              updates.picUrl = newPicUrl
            }
            if (Object.keys(updates).length > 0) {
              await updateWebDAVMusicMeta(song.id, updates)
            }
          }
        } catch (e) {
          // ignore
        }
        return song
      })
    )
      .then(() => {
        return getWebDAVConfig()
      })
      .then((config) => {
        setSongs(config.songs ?? [])
        setScanText('')
        toast('标签加载完成')
      })
      .catch((err: any) => {
        const message = err.message ?? String(err)
        setScanText(message)
        toast(message, 'long')
      })
      .finally(() => {
        setLoading(false)
      })
  }, [songs])

  const showMenu = useCallback(
    (
      musicInfo: LX.WebDAV.MusicInfo,
      index: number,
      position: { x: number; y: number; w: number; h: number }
    ) => {
      webDAVListMenuRef.current?.show({ musicInfo, index }, position)
    },
    []
  )

  const handlePlay = useCallback(
    (musicInfo: LX.WebDAV.MusicInfo) => {
      const index = songs.findIndex((item) => item.id === musicInfo.id)
      if (index < 0) return
      void overwriteListMusics(LIST_IDS.TEMP, songs).then(() => {
        void playList(LIST_IDS.TEMP, index).then(() => {
          void (async () => {
            const config = await getWebDAVConfig()
            const updatedSongs = config.songs ?? []
            setSongs(updatedSongs)
            void syncSongsCover(updatedSongs)
          })()
        })
      })
    },
    [songs]
  )

  const handlePlayLater = useCallback((info: WebDAVSelectInfo) => {
    const musicInfo = info.musicInfo
    addTempPlayList([
      {
        listId: null,
        musicInfo,
      },
    ])
    toast('已添加到稍后播放')
  }, [])

  const handleLoadMetadata = useCallback(async (info: WebDAVSelectInfo) => {
    const musicInfo = info.musicInfo
    if (!musicInfo.meta.filePath) {
      toast('请先下载歌曲')
      return
    }
    try {
      toast('正在读取标签...')
      const fileMetadata = await readMetadata(musicInfo.meta.filePath)
      const picPath = await readPic(musicInfo.meta.filePath).catch(() => null)

      if (!fileMetadata) {
        toast('没有找到标签信息')
        return
      }

      const updates: Record<string, any> = {}
      if (fileMetadata.albumName) updates.albumName = fileMetadata.albumName
      if (fileMetadata.name && !musicInfo.name) updates.name = fileMetadata.name
      if (fileMetadata.singer && !musicInfo.singer) updates.singer = fileMetadata.singer
      if (picPath) {
        const newPicUrl = picPath.startsWith('/') ? `file://${picPath}` : picPath
        updates.picUrl = newPicUrl
      }

      if (Object.keys(updates).length > 0) {
        await updateWebDAVMusicMeta(musicInfo.id, updates)
        setSongs((prevSongs) =>
          prevSongs.map((song) =>
            song.id === musicInfo.id
              ? { ...song, ...updates, meta: { ...song.meta, ...updates } }
              : song
          )
        )
        toast('标签加载成功')
      } else {
        toast('没有新的标签信息')
      }
    } catch (error: any) {
      toast(`加载标签失败：${error.message}`, 'long')
    }
  }, [])

  const handleDownload = useCallback((info: WebDAVSelectInfo) => {
    void handleWebDAVDownload(info.musicInfo).then((newPicUrl) => {
      if (newPicUrl) {
        setSongs((prevSongs) =>
          prevSongs.map((song) =>
            song.id === info.musicInfo.id
              ? { ...song, meta: { ...song.meta, picUrl: newPicUrl } }
              : song
          )
        )
      }
    })
  }, [])

  const handleFetchPicFromOnline = useCallback((info: WebDAVSelectInfo) => {
    void handleFetchWebDAVPicFromOnline(info.musicInfo).then((newPicUrl) => {
      setSongs((prevSongs) =>
        prevSongs.map((song) =>
          song.id === info.musicInfo.id
            ? { ...song, meta: { ...song.meta, picUrl: newPicUrl } }
            : song
        )
      )
    })
  }, [])

  const handleEditMetadata = useCallback((info: WebDAVSelectInfo) => {
    selectedMusicInfoRef.current = info.musicInfo
    metadataEditTypeRef.current?.show(info.musicInfo.meta.filePath, info.musicInfo)
  }, [])

  const handleUpdateMetadata = useCallback(() => {
    if (!selectedMusicInfoRef.current) return
    void loadConfig()
  }, [loadConfig])

  const handleRemove = useCallback((info: WebDAVSelectInfo) => {
    void handleWebDAVRemove(info.musicInfo).then(() => {
      setSongs((prevSongs) => prevSongs.filter((song) => song.id !== info.musicInfo.id))
    })
  }, [])

  const loadFolders = useCallback((folder: LX.WebDAV.DriveFolder | null) => {
    setFolderLoading(true)
    void listWebDAVFolders(folder)
      .then(setFolders)
      .catch((err: any) => {
        const message = err.message ?? String(err)
        toast(message, 'long')
      })
      .finally(() => {
        setFolderLoading(false)
      })
  }, [])

  useEffect(() => {
    loadConfig()
  }, [loadConfig])

  useEffect(() => {
    if (!hasConfig) return
    loadFolders(currentFolder)
  }, [hasConfig, currentFolder, loadFolders])

  useEffect(() => {
    const handleWebdavPicUpdated = (musicId: string, picUrl: string) => {
      setSongs((prevSongs) =>
        prevSongs.map((song) =>
          song.id === musicId ? { ...song, meta: { ...song.meta, picUrl } } : song
        )
      )
    }

    global.app_event.on('webdavPicUpdated', handleWebdavPicUpdated)
    return () => {
      global.app_event.off('webdavPicUpdated', handleWebdavPicUpdated)
    }
  }, [])

  const handleScan = useCallback(() => {
    if (!hasConfig) {
      toast('请先在设置中配置 WebDAV')
      setActiveTab('config')
      return
    }
    const runScan = () => {
      setLoading(true)
      setScanText('开始扫描...')
      void scanWebDAVSongs(selectedFolder, (count, path) => {
        setScanText(`已找到 ${count} 首，正在扫描：${path}`)
      })
        .then((config) => {
          setSongs(config.songs ?? [])
          setScannedAt(config.scannedAt)
          setScanText('')
          setActiveTab('list')
          toast(`扫描完成：${config.songs.length} 首`)
        })
        .catch((err: any) => {
          const message = err.message ?? String(err)
          setScanText(message)
          toast(message, 'long')
        })
        .finally(() => {
          setLoading(false)
        })
    }
    if (!selectedFolder) {
      void confirmDialog({
        title: '扫描 WebDAV 根目录',
        message: '根目录扫描会递归读取所有子目录。文件夹很多时可能较慢。确定继续扫描根目录？',
        confirmButtonText: '继续扫描',
      }).then((confirmed) => {
        if (confirmed) runScan()
      })
      return
    }
    runScan()
  }, [hasConfig, selectedFolder])

  const handleSelectCurrentFolder = useCallback(() => {
    setLoading(true)
    void saveWebDAVSelectedFolder(currentFolder)
      .then((config) => {
        setSelectedFolder(config.selectedFolder ?? null)
        toast(`已选择：${getFolderName(config.selectedFolder)}`)
      })
      .catch((err: any) => {
        toast(err.message ?? String(err), 'long')
      })
      .finally(() => {
        setLoading(false)
      })
  }, [currentFolder])

  const scrollToMusic = useCallback(
    (musicId: string) => {
      let list = filteredSongs
      let index = list.findIndex((item) => item.id === musicId)
      if (index < 0 && searchText) {
        setSearchText('')
        list = songs
        index = list.findIndex((item) => item.id === musicId)
      }
      if (index < 0) return
      setActiveTab('list')
      requestAnimationFrame(() => {
        setTimeout(
          () => {
            try {
              listRef.current?.scrollToIndex({
                index,
                viewPosition: 0.3,
                animated: true,
              })
            } catch {
              // 80/160ms 内列表可能因搜索/过滤/数据刷新而变化，索引越界时降级为不滚动而非崩溃
            }
          },
          searchText ? 160 : 80
        )
      })
    },
    [filteredSongs, searchText, songs]
  )

  useEffect(() => {
    const handleJumpPosition = () => {
      const rawMusicInfo = playerState.playMusicInfo.musicInfo
      const musicInfo =
        rawMusicInfo && 'progress' in rawMusicInfo ? rawMusicInfo.metadata.musicInfo : rawMusicInfo
      if (!musicInfo) return
      pendingJumpIdRef.current = musicInfo.id
      scrollToMusic(musicInfo.id)
    }
    // @ts-ignore - jumpWebDAVPosition is a custom event
    global.app_event.on('jumpWebDAVPosition', handleJumpPosition)
    return () => {
      // @ts-ignore - jumpWebDAVPosition is a custom event
      global.app_event.off('jumpWebDAVPosition', handleJumpPosition)
    }
  }, [scrollToMusic])

  useEffect(() => {
    if (activeTab !== 'list' || !pendingJumpIdRef.current) return
    const musicId = pendingJumpIdRef.current
    pendingJumpIdRef.current = null
    scrollToMusic(musicId)
  }, [activeTab, scrollToMusic])

  // ---- 多选 + 批量下载 ----
  const multipleModeBarRef = useRef<MultipleModeBarType>(null)
  const [isMultiSelect, setIsMultiSelect] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [rangeMode, setRangeMode] = useState(false)
  const lastSelectedIndexRef = useRef<number | null>(null)

  const handleEnterSelect = useCallback((id: string, index: number) => {
    setSelectedIds(new Set([id]))
    lastSelectedIndexRef.current = index
    setIsMultiSelect(true)
    multipleModeBarRef.current?.show()
  }, [])

  const handleToggleSelect = useCallback(
    (item: LX.WebDAV.MusicInfo, index: number) => {
      const id = item.id
      if (
        rangeMode &&
        lastSelectedIndexRef.current != null &&
        lastSelectedIndexRef.current !== index
      ) {
        const [a, b] = [lastSelectedIndexRef.current, index].sort((x, y) => x - y)
        const idxs: number[] = []
        for (let i = a; i <= b; i++) idxs.push(i)
        setSelectedIds((prev) => {
          const allSelected = idxs.every((i) => prev.has(filteredSongs[i]?.id))
          const next = new Set(prev)
          for (const i of idxs) {
            const song = filteredSongs[i]
            if (!song) continue
            if (allSelected) next.delete(song.id)
            else next.add(song.id)
          }
          return next
        })
      } else {
        setSelectedIds((prev) => {
          const next = new Set(prev)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }
      lastSelectedIndexRef.current = index
    },
    [rangeMode, filteredSongs]
  )

  const handleLongPressSong = useCallback(
    (item: LX.WebDAV.MusicInfo, index: number) => {
      if (!isMultiSelect) handleEnterSelect(item.id, index)
      else handleToggleSelect(item, index)
    },
    [isMultiSelect, handleEnterSelect, handleToggleSelect]
  )

  const handleSelectAllWebDAV = useCallback(
    (isAll: boolean) => {
      setSelectedIds(isAll ? new Set(filteredSongs.map((s) => s.id)) : new Set())
      multipleModeBarRef.current?.setIsSelectAll(isAll)
    },
    [filteredSongs]
  )

  const handleExitSelectWebDAV = useCallback(() => {
    setIsMultiSelect(false)
    setSelectedIds(new Set())
    setRangeMode(false)
    lastSelectedIndexRef.current = null
    multipleModeBarRef.current?.exitSelectMode()
  }, [])

  const handleWebDAVBatchSelected = useCallback(() => {
    const selected = songs.filter((s) => selectedIds.has(s.id))
    if (!selected.length) return
    void handleWebDAVBatchDownload(selected)
    handleExitSelectWebDAV()
  }, [songs, selectedIds, handleExitSelectWebDAV])

  const handleToggleMultiSelect = useCallback(() => {
    if (isMultiSelect) {
      handleExitSelectWebDAV()
    } else {
      setIsMultiSelect(true)
      multipleModeBarRef.current?.show()
    }
  }, [isMultiSelect, handleExitSelectWebDAV])

  const renderSong: ListRenderItem<LX.WebDAV.MusicInfo> = useCallback(
    ({ item, index }) => (
      <SongItem
        item={item}
        index={index}
        isPlaying={playMusicInfo.musicInfo?.id === item.id}
        isMultiSelect={isMultiSelect}
        isSelected={selectedIds.has(item.id)}
        onPress={handlePlay}
        onToggleSelect={handleToggleSelect}
        onLongPress={handleLongPressSong}
        onShowMenu={showMenu}
        width={isHorizontalMode ? '50%' : '100%'}
      />
    ),
    [
      handlePlay,
      showMenu,
      playMusicInfo.musicInfo?.id,
      isMultiSelect,
      selectedIds,
      handleToggleSelect,
      handleLongPressSong,
      isHorizontalMode,
    ]
  )

  const headerText = useMemo(() => {
    if (searchText.trim()) return `${filteredSongs.length}/${songs.length} 首`
    return `${songs.length} 首${scannedAt ? ` · ${formatTime(scannedAt)}` : ''}`
  }, [filteredSongs.length, scannedAt, searchText, songs.length])

  const handleToggleSearch = useCallback(() => {
    setSearchVisible((visible) => {
      const nextVisible = !visible
      if (nextVisible) {
        requestAnimationFrame(() => {
          searchInputRef.current?.focus()
        })
      } else {
        setSearchText('')
        Keyboard.dismiss()
      }
      return nextVisible
    })
  }, [])

  const handleClearSearch = useCallback(() => {
    if (searchText) {
      setSearchText('')
      searchInputRef.current?.focus()
      return
    }
    setSearchVisible(false)
    Keyboard.dismiss()
  }, [searchText])

  const renderConfig = () => (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      onScrollBeginDrag={Keyboard.dismiss}
      style={styles.scroll}
      contentContainerStyle={[styles.content, { paddingBottom: bottomSafePadding }]}
    >
      <View style={{ ...styles.panel, borderColor: theme['c-border-background'] }}>
        <Text style={styles.label}>连接状态</Text>
        <Text color={hasConfig ? theme['c-primary-font'] : theme['c-font-label']}>
          {hasConfig ? '已配置' : '未配置，请在设置中配置 WebDAV'}
        </Text>
      </View>

      <View style={{ ...styles.panel, borderColor: theme['c-border-background'] }}>
        <Text style={styles.label}>下载上传路径</Text>
        <Text color={theme['c-font-label']} style={styles.meta}>
          当前：{webdavUploadPath || '/LX_Music/'}
        </Text>
        <View style={styles.buttonRow}>
          <Button
            style={{ ...styles.button, backgroundColor: theme['c-button-background'] }}
            disabled={!hasConfig}
            onPress={() => dirPickerRef.current?.show(webdavUploadPath)}
          >
            <Text color={theme['c-button-font']}>浏览 WebDAV 目录</Text>
          </Button>
        </View>
      </View>

      <View style={{ ...styles.panel, borderColor: theme['c-border-background'] }}>
        <Text style={styles.label}>目录</Text>
        <Text color={theme['c-font-label']} style={styles.meta}>
          当前：{getFolderName(currentFolder)}
        </Text>
        <Text color={theme['c-font-label']} style={styles.meta}>
          已选择：{getFolderName(selectedFolder)}
        </Text>
        <View style={styles.buttonRow}>
          <Button
            style={{ ...styles.button, backgroundColor: theme['c-button-background'] }}
            disabled={!hasConfig || folderLoading || !folderStack.length}
            onPress={() => setFolderStack((prev) => prev.slice(0, -1))}
          >
            <Text color={theme['c-button-font']}>返回上级</Text>
          </Button>
          <Button
            style={{ ...styles.button, backgroundColor: theme['c-button-background'] }}
            disabled={!hasConfig || loading}
            onPress={handleSelectCurrentFolder}
          >
            <Text color={theme['c-button-font']}>选择当前目录</Text>
          </Button>
        </View>

        {folderLoading ? (
          <Text style={styles.tip} color={theme['c-font-label']}>
            正在读取目录...
          </Text>
        ) : folders.length ? (
          folders.map((folder) => (
            <TouchableOpacity
              key={folder.id}
              style={{ ...styles.folderItem, borderBottomColor: theme['c-border-background'] }}
              onPress={() => setFolderStack((prev) => [...prev, folder])}
            >
              <Text numberOfLines={1}>{folder.name}</Text>
              <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
                {folder.path}
              </Text>
            </TouchableOpacity>
          ))
        ) : (
          <Text style={styles.tip} color={theme['c-font-label']}>
            {hasConfig ? '当前目录没有子目录。' : '请先在设置中配置 WebDAV。'}
          </Text>
        )}
      </View>
    </ScrollView>
  )

  const renderFolders = () => (
    <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, { paddingBottom: bottomSafePadding }]}>
      <TouchableOpacity
        style={{ ...styles.folderItem, borderBottomColor: theme['c-border-background'] }}
        onPress={() => {
          handleSetFilterPath(null)
          setActiveTab('list')
        }}
      >
        <View style={styles.folderItemInfo}>
          <SvgIcon
            name="music-list"
            size={18}
            color={theme['c-primary-font']}
            style={{ marginRight: 10 }}
          />
          <View style={{ flex: 1 }}>
            <Text>全部歌曲</Text>
          </View>
          <Text size={12} color={theme['c-font-label']}>
            {songs.length} 首
          </Text>
        </View>
      </TouchableOpacity>
      {songFolders.length ? (
        songFolders.map((folder) => (
          <TouchableOpacity
            key={folder.path}
            style={{ ...styles.folderItem, borderBottomColor: theme['c-border-background'] }}
            onPress={() => {
              handleSetFilterPath(folder.path)
              setActiveTab('list')
            }}
          >
            <View style={styles.folderItemInfo}>
              <SvgIcon
                name="folder"
                size={18}
                color={theme['c-primary-font']}
                style={{ marginRight: 10 }}
              />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1}>{folder.name}</Text>
                <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
                  {folder.path}
                </Text>
              </View>
              <Text size={12} color={theme['c-font-label']}>
                {folder.count} 首
              </Text>
            </View>
          </TouchableOpacity>
        ))
      ) : (
        <View style={styles.empty}>
          <Text color={theme['c-font-label']}>还没有扫描到包含音乐的文件夹</Text>
        </View>
      )}
    </ScrollView>
  )

  const renderList = () => (
    <View style={styles.listPage}>
      <View style={{ ...styles.listHeader, borderBottomColor: theme['c-border-background'] }}>
        <View style={styles.listHeaderText}>
          {searchVisible ? (
            <TextInput
              ref={searchInputRef}
              value={searchText}
              placeholder="搜索歌曲或歌手"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onChangeText={setSearchText}
              placeholderTextColor={theme['c-font-label']}
              selectionColor={theme['c-primary-light-100-alpha-300']}
              style={{
                ...styles.searchInput,
                color: theme['c-font'],
                borderColor: theme['c-border-background'],
                ...(customFontFamily ? { fontFamily: customFontFamily } : null),
              }}
              placeholderTextStyle={customFontFamily ? { fontFamily: customFontFamily } : undefined}
            />
          ) : (
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text numberOfLines={1} style={{ flex: 1 }}>
                  {filterPath
                    ? `文件夹：${filterPath.split('/').pop() || '根目录'}`
                    : `已选择：${getFolderName(selectedFolder)}`}
                </Text>
                {filterPath ? (
                  <TouchableOpacity
                    onPress={() => handleSetFilterPath(null)}
                    style={{ marginLeft: 8 }}
                  >
                    <Icon name="close" size={12} color={theme['c-primary-font']} />
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
                {scanText || headerText}
              </Text>
            </View>
          )}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
          <TouchableOpacity
            style={[styles.headerIconButton, { marginLeft: 6 }]}
            onPress={handleToggleSearch}
          >
            <Icon
              name="search-2"
              size={16}
              color={searchVisible ? theme['c-primary-font'] : theme['c-font-label']}
            />
          </TouchableOpacity>
          {searchVisible ? (
            <TouchableOpacity
              style={[styles.headerIconButton, { marginLeft: 6 }]}
              onPress={handleClearSearch}
            >
              <Icon name="close" size={13} color={theme['c-font-label']} />
            </TouchableOpacity>
          ) : null}
          <Button
            style={{
              ...styles.scanButton,
              backgroundColor: theme['c-button-background'],
              marginLeft: 6,
            }}
            disabled={!hasConfig || loading}
            onPress={handleScan}
          >
            <Text color={theme['c-button-font']}>扫描</Text>
          </Button>
          <Button
            style={{
              ...styles.scanButton,
              backgroundColor: theme['c-button-background'],
              marginLeft: 6,
            }}
            onPress={handleToggleMultiSelect}
          >
            <Text color={theme['c-button-font']}>{isMultiSelect ? '取消' : '多选'}</Text>
          </Button>
        </View>
      </View>
      <FlatList
        key={`webdav_${columnCount}`}
        ref={listRef}
        data={filteredSongs}
        renderItem={renderSong}
        keyExtractor={(item) => item.id}
        style={{ flex: 1 }}
        numColumns={columnCount}
        getItemLayout={(data, index) => ({
          length: ITEM_HEIGHT,
          offset: ITEM_HEIGHT * Math.floor(index / columnCount),
          index,
        })}
        contentContainerStyle={{ paddingBottom: isMultiSelect ? scaleSizeH(40) : 0 }}
        onScrollToIndexFailed={(info) => {
          listRef.current?.scrollToOffset({
            offset: Math.max(0, info.averageItemLength * info.index),
            animated: true,
          })
        }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text color={theme['c-font-label']}>
              {searchText.trim() ? '没有匹配的歌曲' : '还没有扫描到歌曲'}
            </Text>
          </View>
        }
        refreshControl={
          <RefreshControl
            colors={[theme['c-primary']]}
            refreshing={loading}
            onRefresh={handleRefresh}
          />
        }
      />
      <MultipleModeBar
        ref={multipleModeBarRef}
        onSwitchMode={(mode) => setRangeMode(mode === 'range')}
        onSelectAll={handleSelectAllWebDAV}
        onExitSelectMode={handleExitSelectWebDAV}
        onDownload={handleWebDAVBatchSelected}
      />
    </View>
  )

  return (
    <View style={styles.container}>
      {pillTabs ? (
        <View style={pillStyles.row}>
          <View
            style={[pillStyles.pill, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}
          >
            <TabButton
              pill
              label="列表"
              tab="list"
              activeTab={activeTab}
              onPress={() => setActiveTab('list')}
            />
            <TabButton
              pill
              label="文件列表"
              tab="folders"
              activeTab={activeTab}
              onPress={() => setActiveTab('folders')}
            />
            <TabButton
              pill
              label="配置"
              tab="config"
              activeTab={activeTab}
              onPress={() => setActiveTab('config')}
            />
          </View>
        </View>
      ) : (
        <View style={{ ...styles.tabs, borderBottomColor: theme['c-border-background'] }}>
          <TabButton
            label="列表"
            tab="list"
            activeTab={activeTab}
            onPress={() => setActiveTab('list')}
          />
          <TabButton
            label="文件列表"
            tab="folders"
            activeTab={activeTab}
            onPress={() => setActiveTab('folders')}
          />
          <TabButton
            label="配置"
            tab="config"
            activeTab={activeTab}
            onPress={() => setActiveTab('config')}
          />
          <DriveSwitcher active="webdav" />
        </View>
      )}
      {activeTab === 'config'
        ? renderConfig()
        : activeTab === 'folders'
          ? renderFolders()
          : renderList()}
      <WebDAVListMenu
        ref={webDAVListMenuRef}
        onPlay={(info) => handlePlay(info.musicInfo)}
        onPlayLater={handlePlayLater}
        onDownload={handleDownload}
        onFetchPicFromOnline={handleFetchPicFromOnline}
        onEditMetadata={handleEditMetadata}
        onRemove={handleRemove}
        onLoadMetadata={handleLoadMetadata}
      />
      <MetadataEditModal ref={metadataEditTypeRef} onUpdate={handleUpdateMetadata} />
      <WebDavDirPicker
        ref={dirPickerRef}
        onSelect={(path) => updateSetting({ 'sync.webdav.uploadPath': path })}
      />
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  tab: {
    paddingRight: 18,
  },
  tabText: {
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 2,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 12,
  },
  panel: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 4,
    padding: 10,
    marginBottom: 10,
  },
  label: {
    marginBottom: 6,
  },
  meta: {
    marginTop: 5,
  },
  tip: {
    marginTop: 6,
    lineHeight: 18,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 12,
  },
  button: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    marginRight: 10,
    marginBottom: 8,
  },
  folderItem: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
  },
  folderItemInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  listPage: {
    flex: 1,
  },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  listHeaderText: {
    flex: 1,
    paddingRight: 8,
  },
  searchInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 4,
    height: 34,
    paddingHorizontal: 8,
    paddingVertical: 0,
    fontSize: 13,
  },
  headerIconButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
  },
  songItem: {
    height: ITEM_HEIGHT,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    paddingRight: 2,
  },
  songItemLeft: {
    flex: 1,
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  sn: {
    width: 70,
    justifyContent: 'center',
    alignItems: 'center',
    paddingLeft: 5,
    paddingRight: 5,
  },
  albumArtPlaceholder: {
    width: 52,
    height: 52,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.1)',
  },
  albumArt: {
    width: 52,
    height: 52,
    borderRadius: 4,
  },
  itemInfo: {
    flexGrow: 1,
    flexShrink: 1,
    paddingRight: 2,
  },
  listItemSingle: {
    paddingTop: 3,
    flexDirection: 'row',
  },
  listItemSingleText: {
    flexGrow: 0,
    flexShrink: 1,
    fontWeight: '300',
  },
  moreButton: {
    height: '80%',
    paddingLeft: 10,
    paddingRight: 16,
    justifyContent: 'center',
  },
  empty: {
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
