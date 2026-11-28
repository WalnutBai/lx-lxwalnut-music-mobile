import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FlatList,
  Keyboard,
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
import { useTheme } from '@/store/theme/hook'
import { confirmDialog, createStyle, openUrl, toast } from '@/utils/tools'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
import { LIST_IDS, LIST_ITEM_HEIGHT } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { scaleSizeH } from '@/utils/pixelRatio'
import { setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import { getActiveNavId, registerListLocator } from '@/core/listLocator'
import { usePlayMusicInfo } from '@/store/player/hook'
import {
  clearOneDriveAuth,
  createOneDriveDeviceCode,
  getOneDriveAuth,
  pollOneDriveDeviceCode,
} from '@/core/oneDrive/auth'
import {
  getOneDriveConfig,
  listOneDriveFolders,
  saveOneDriveSelectedFolder,
  scanOneDriveSongs,
} from '@/core/oneDrive/drive'
import DriveTabBar, { type DriveId } from '../DriveTabBar'
import { SectionCard } from '../Setting/components/Section'
import { EnterAnimPage } from '@/components/common/EnterAnim'

type ActiveTab = 'config' | 'list'
const ITEM_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

/** Stable list key so long-press locating can find this list again. */
export const ONEDRIVE_MUSIC_LIST_ID = 'onedrive_music'

const getDriveTabs = () =>
  [
    { key: 'list', label: global.i18n.t('onedrive_tab_list') },
    { key: 'config', label: global.i18n.t('onedrive_tab_config') },
  ] as const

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

const getFolderName = (folder?: LX.OneDrive.DriveFolder | null) =>
  folder?.path || global.i18n.t('onedrive_root_folder')

const SongItem = memo(
  ({
    item,
    index,
    isPlaying,
    onPress,
  }: {
    item: LX.OneDrive.MusicInfo
    index: number
    isPlaying: boolean
    onPress: (musicInfo: LX.OneDrive.MusicInfo) => void
  }) => {
    const theme = useTheme()
    const subText = item.singer || item.meta.filePath
    const sizeText = formatSize(item.meta.size)
    const timeText = formatBriefTime(item.meta.lastModifiedTime)
    const detailText = [sizeText, timeText].filter(Boolean).join(' · ')

    return (
      <View
        style={{
          ...styles.songItem,
          backgroundColor: isPlaying ? theme['c-primary-background-hover'] : 'transparent',
        }}
      >
        <TouchableOpacity style={styles.songItemLeft} onPress={() => onPress(item)}>
          <View style={styles.sn}>
            <Image url={item.meta.picUrl} style={styles.albumArt} cache={false} />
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
      </View>
    )
  }
)

export default memo(
  ({
    pillTabs: _pillTabs = false,
    onSwitchDrive,
  }: {
    pillTabs?: boolean
    onSwitchDrive?: (id: DriveId) => void
  }) => {
    const theme = useTheme()
    const bottomSafePadding = useBottomPlayerSafePadding()
    const customFontFamily = theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined
    const playMusicInfo = usePlayMusicInfo()
    const [activeTab, setActiveTab] = useState<ActiveTab>('config')
    const [clientId, setClientId] = useState('')
    const [authInfo, setAuthInfo] = useState<LX.OneDrive.AuthInfo | null>(null)
    const [deviceInfo, setDeviceInfo] = useState<LX.OneDrive.DeviceCodeInfo | null>(null)
    const [statusText, setStatusText] = useState('')
    const [loading, setLoading] = useState(false)
    const [folderStack, setFolderStack] = useState<LX.OneDrive.DriveFolder[]>([])
    const [folders, setFolders] = useState<LX.OneDrive.DriveFolder[]>([])
    const [selectedFolder, setSelectedFolder] = useState<LX.OneDrive.DriveFolder | null>(null)
    const [songs, setSongs] = useState<LX.OneDrive.MusicInfo[]>([])
    const [scannedAt, setScannedAt] = useState<number | undefined>()
    const [folderLoading, setFolderLoading] = useState(false)
    const [scanText, setScanText] = useState('')
    const [searchVisible, setSearchVisible] = useState(false)
    const [searchText, setSearchText] = useState('')
    const listRef = useRef<FlatList<LX.OneDrive.MusicInfo>>(null)
    const searchInputRef = useRef<TextInput>(null)
    const pendingJumpIdRef = useRef<string | null>(null)

    const currentFolder = folderStack.at(-1) ?? null

    const accountName =
      authInfo?.account?.displayName ||
      authInfo?.account?.mail ||
      authInfo?.account?.userPrincipalName ||
      ''

    const filteredSongs = useMemo(() => {
      const text = searchText.trim().toLowerCase()
      if (!text) return songs
      return songs.filter((item) => {
        return [item.name, item.singer, item.meta.fileName, item.meta.filePath].some((value) =>
          (value ?? '').toLowerCase().includes(text)
        )
      })
    }, [searchText, songs])

    const loadConfig = useCallback(() => {
      void Promise.all([getOneDriveAuth(), getOneDriveConfig()]).then(([auth, config]) => {
        setAuthInfo(auth)
        setClientId(auth?.clientId ?? '')
        setSelectedFolder(config.selectedFolder ?? null)
        setSongs(config.songs ?? [])
        setScannedAt(config.scannedAt)
      })
    }, [])

    const loadFolders = useCallback((folder: LX.OneDrive.DriveFolder | null) => {
      setFolderLoading(true)
      void listOneDriveFolders(folder)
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
      if (!authInfo) return
      loadFolders(currentFolder)
    }, [authInfo, currentFolder, loadFolders])

    const handleDeviceLogin = useCallback(() => {
      Keyboard.dismiss()
      setLoading(true)
      setStatusText(global.i18n.t('onedrive_generating_code'))
      void createOneDriveDeviceCode(clientId)
        .then(async (info) => {
          setDeviceInfo(info)
          setStatusText(global.i18n.t('onedrive_auth_hint'))
          await openUrl(info.verificationUriComplete ?? info.verificationUri)
          return pollOneDriveDeviceCode(info)
        })
        .then((info) => {
          setAuthInfo(info)
          setDeviceInfo(null)
          setStatusText('')
          toast(global.i18n.t('onedrive_login_success'))
        })
        .catch((err: any) => {
          const message = err.message ?? String(err)
          setStatusText(message)
          toast(message, 'long')
        })
        .finally(() => {
          setLoading(false)
        })
    }, [clientId])

    const handleLogout = useCallback(() => {
      setLoading(true)
      void clearOneDriveAuth()
        .then(() => {
          setAuthInfo(null)
          setDeviceInfo(null)
          setStatusText('')
          setFolders([])
          setFolderStack([])
          toast(global.i18n.t('onedrive_logout_success'))
        })
        .catch((err: any) => {
          toast(err.message ?? String(err), 'long')
        })
        .finally(() => {
          setLoading(false)
        })
    }, [])

    const handleSelectCurrentFolder = useCallback(() => {
      setLoading(true)
      void saveOneDriveSelectedFolder(currentFolder)
        .then((config) => {
          setSelectedFolder(config.selectedFolder ?? null)
          toast(global.i18n.t('webdav_selected', { name: getFolderName(config.selectedFolder) }))
        })
        .catch((err: any) => {
          toast(err.message ?? String(err), 'long')
        })
        .finally(() => {
          setLoading(false)
        })
    }, [currentFolder])

    const handleScan = useCallback(() => {
      if (!authInfo) {
        toast(global.i18n.t('onedrive_login_required'))
        setActiveTab('config')
        return
      }
      const runScan = () => {
        setLoading(true)
        setScanText(global.i18n.t('webdav_scan_start'))
        void scanOneDriveSongs(selectedFolder, (count, path) => {
          setScanText(global.i18n.t('webdav_scanning', { count, path }))
        })
          .then((config) => {
            setSongs(config.songs)
            setScannedAt(config.scannedAt)
            setScanText('')
            setActiveTab('list')
            toast(global.i18n.t('webdav_scan_done', { num: config.songs.length }))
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
          title: global.i18n.t('onedrive_scan_root_title'),
          message: global.i18n.t('onedrive_scan_root_message'),
          confirmButtonText: global.i18n.t('webdav_scan_root_confirm'),
        }).then((confirmed) => {
          if (confirmed) runScan()
        })
        return
      }
      runScan()
    }, [authInfo, selectedFolder])

    const handlePlay = useCallback(
      (musicInfo: LX.OneDrive.MusicInfo) => {
        const index = songs.findIndex((item) => item.id === musicInfo.id)
        if (index < 0) return
        void setTempList(ONEDRIVE_MUSIC_LIST_ID, songs as any).then(() => {
          void playList(LIST_IDS.TEMP, index)
        })
      },
      [songs]
    )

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
              } catch {}
            },
            searchText ? 160 : 80
          )
        })
      },
      [filteredSongs, searchText, songs]
    )

    useEffect(() => {
      const isDriveNav = (id: string) => id === 'nav_onedrive' || id === 'nav_webdav'
      return registerListLocator(ONEDRIVE_MUSIC_LIST_ID, {
        navId: () => {
          const current = getActiveNavId()
          return isDriveNav(current) ? current : 'nav_onedrive'
        },
        isActive: () => isDriveNav(getActiveNavId()),
        scroll: (musicInfo) => {
          pendingJumpIdRef.current = musicInfo.id
          scrollToMusic(musicInfo.id)
        },
      })
    }, [scrollToMusic])

    useEffect(() => {
      if (activeTab !== 'list' || !pendingJumpIdRef.current) return
      const musicId = pendingJumpIdRef.current
      pendingJumpIdRef.current = null
      scrollToMusic(musicId)
    }, [activeTab, scrollToMusic])

    const renderSong: ListRenderItem<LX.OneDrive.MusicInfo> = useCallback(
      ({ item, index }) => (
        <SongItem
          item={item}
          index={index}
          isPlaying={playMusicInfo.musicInfo?.id === item.id}
          onPress={handlePlay}
        />
      ),
      [handlePlay, playMusicInfo.musicInfo?.id]
    )

    const headerText = useMemo(() => {
      if (searchText.trim())
        return global.i18n.t('my_page_count_tracks', {
          num: `${filteredSongs.length}/${songs.length}`,
        })
      return `${global.i18n.t('my_page_count_tracks', { num: songs.length })}${
        scannedAt ? ` · ${formatTime(scannedAt)}` : ''
      }`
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
      <EnterAnimPage active={activeTab === 'config'}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={Keyboard.dismiss}
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingBottom: bottomSafePadding }]}
        >
          <SectionCard contentStyle={styles.configCard}>
            <Text style={styles.label}>{global.i18n.t('onedrive_login_status')}</Text>
            <Text color={authInfo ? theme['c-primary-font'] : theme['c-font']}>
              {authInfo
                ? accountName
                  ? global.i18n.t('onedrive_logged_in_with', { name: accountName })
                  : global.i18n.t('onedrive_logged_in')
                : global.i18n.t('onedrive_not_logged_in')}
            </Text>
            {authInfo ? (
              <Text style={styles.meta} color={theme['c-font']}>
                {global.i18n.t('onedrive_token_expiry', { time: formatTime(authInfo.expiresAt) })}
              </Text>
            ) : null}
          </SectionCard>

          <SectionCard contentStyle={styles.configCard}>
            <Text style={styles.label}>{global.i18n.t('onedrive_client_id')}</Text>
            <TextInput
              value={clientId}
              editable={!loading}
              placeholder="client_id"
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setClientId}
              placeholderTextColor={theme['c-font']}
              selectionColor={theme['c-primary-light-100-alpha-300']}
              style={{
                ...styles.input,
                borderColor: theme['c-border-background'],
                color: theme['c-font'],
              }}
            />
            <Text style={styles.tip} color={theme['c-font']}>
              {global.i18n.t('onedrive_permissions')}
            </Text>
            <View style={styles.buttonRow}>
              <Button
                style={{ ...styles.button, backgroundColor: theme['c-button-background'] }}
                disabled={loading || !clientId.trim()}
                onPress={handleDeviceLogin}
              >
                <Text color={theme['c-button-font']}>{global.i18n.t('onedrive_device_login')}</Text>
              </Button>
              <Button
                style={{ ...styles.button, backgroundColor: theme['c-button-background'] }}
                disabled={loading || !authInfo}
                onPress={handleLogout}
              >
                <Text color={theme['c-button-font']}>{global.i18n.t('onedrive_logout')}</Text>
              </Button>
            </View>
          </SectionCard>

          <SectionCard contentStyle={styles.configCard}>
            <Text style={styles.label}>{global.i18n.t('onedrive_config_guide')}</Text>
            <Text style={styles.tip} color={theme['c-font']}>
              {global.i18n.t('onedrive_step1')}
            </Text>
            <Text style={styles.tip} color={theme['c-font']}>
              {global.i18n.t('onedrive_step2')}
            </Text>
            <Text style={styles.tip} color={theme['c-font']}>
              {global.i18n.t('onedrive_step3')}
            </Text>
            <Text style={styles.tip} color={theme['c-font']}>
              {global.i18n.t('onedrive_step4')}
            </Text>
            <Text style={styles.tip} color={theme['c-font']}>
              {global.i18n.t('onedrive_step5')}
            </Text>
          </SectionCard>

          <SectionCard contentStyle={styles.configCard}>
            <Text style={styles.label}>{global.i18n.t('onedrive_device_code')}</Text>
            {deviceInfo ? (
              <>
                <Text selectable size={22} color={theme['c-primary-font']} style={styles.codeText}>
                  {deviceInfo.userCode}
                </Text>
                <Text selectable style={styles.tip} color={theme['c-font']}>
                  {deviceInfo.message ??
                    global.i18n.t('onedrive_open_uri_hint', { uri: deviceInfo.verificationUri })}
                </Text>
              </>
            ) : (
              <Text style={styles.tip} color={theme['c-font']}>
                {global.i18n.t('onedrive_device_code_hint')}
              </Text>
            )}
            {statusText ? (
              <Text style={styles.meta} color={theme['c-font']}>
                {statusText}
              </Text>
            ) : null}
          </SectionCard>

          <SectionCard contentStyle={styles.configCard}>
            <Text style={styles.label}>{global.i18n.t('webdav_folder')}</Text>
            <Text color={theme['c-font']} style={styles.meta}>
              {global.i18n.t('webdav_current')}
              {getFolderName(currentFolder)}
            </Text>
            <Text color={theme['c-font']} style={styles.meta}>
              {global.i18n.t('onedrive_selected_short')}
              {getFolderName(selectedFolder)}
            </Text>
            <View style={styles.buttonRow}>
              <Button
                style={{ ...styles.button, backgroundColor: theme['c-button-background'] }}
                disabled={!authInfo || folderLoading || !folderStack.length}
                onPress={() => setFolderStack((prev) => prev.slice(0, -1))}
              >
                <Text color={theme['c-button-font']}>{global.i18n.t('webdav_back_parent')}</Text>
              </Button>
              <Button
                style={{ ...styles.button, backgroundColor: theme['c-button-background'] }}
                disabled={!authInfo || loading}
                onPress={handleSelectCurrentFolder}
              >
                <Text color={theme['c-button-font']}>{global.i18n.t('webdav_select_current')}</Text>
              </Button>
              <Button
                style={{ ...styles.button, backgroundColor: theme['c-button-background'] }}
                disabled={!authInfo || loading}
                onPress={handleScan}
              >
                <Text color={theme['c-button-font']}>
                  {global.i18n.t('onedrive_scan_selected')}
                </Text>
              </Button>
            </View>

            {folderLoading ? (
              <Text style={styles.tip} color={theme['c-font']}>
                {global.i18n.t('webdav_reading_dir')}
              </Text>
            ) : folders.length ? (
              folders.map((folder) => (
                <TouchableOpacity
                  key={folder.id}
                  style={{ ...styles.folderItem, borderBottomColor: theme['c-border-background'] }}
                  onPress={() => setFolderStack((prev) => [...prev, folder])}
                >
                  <Text numberOfLines={1}>{folder.name}</Text>
                  <Text size={11} color={theme['c-font']} numberOfLines={1}>
                    {folder.path}
                  </Text>
                </TouchableOpacity>
              ))
            ) : (
              <Text style={styles.tip} color={theme['c-font']}>
                {authInfo
                  ? global.i18n.t('webdav_no_subdir')
                  : global.i18n.t('onedrive_login_to_browse')}
              </Text>
            )}
          </SectionCard>
        </ScrollView>
      </EnterAnimPage>
    )

    const renderList = () => (
      <View style={styles.listPage}>
        <View style={{ ...styles.listHeader, borderBottomColor: theme['c-border-background'] }}>
          <View style={styles.listHeaderText}>
            {searchVisible ? (
              <TextInput
                ref={searchInputRef}
                value={searchText}
                placeholder={global.i18n.t('webdav_search_placeholder')}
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
                placeholderTextStyle={
                  customFontFamily ? { fontFamily: customFontFamily } : undefined
                }
              />
            ) : (
              <>
                <Text numberOfLines={1}>
                  {global.i18n.t('onedrive_selected_short')}
                  {getFolderName(selectedFolder)}
                </Text>
                <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
                  {scanText || headerText}
                </Text>
              </>
            )}
          </View>
          <TouchableOpacity style={styles.headerIconButton} onPress={handleToggleSearch}>
            <Icon
              name="search-2"
              size={16}
              color={searchVisible ? theme['c-primary-font'] : theme['c-font-label']}
            />
          </TouchableOpacity>
          {searchVisible ? (
            <TouchableOpacity style={styles.headerIconButton} onPress={handleClearSearch}>
              <Icon name="close" size={13} color={theme['c-font-label']} />
            </TouchableOpacity>
          ) : null}
          <Button
            style={{ ...styles.scanButton, backgroundColor: theme['c-button-background'] }}
            disabled={!authInfo || loading}
            onPress={handleScan}
          >
            <Text color={theme['c-button-font']}>{global.i18n.t('webdav_scan')}</Text>
          </Button>
        </View>
        <FlatList
          ref={listRef}
          data={filteredSongs}
          renderItem={renderSong}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingBottom: bottomSafePadding }}
          getItemLayout={(data, index) => ({
            length: ITEM_HEIGHT,
            offset: ITEM_HEIGHT * index,
            index,
          })}
          onScrollToIndexFailed={(info) => {
            listRef.current?.scrollToOffset({
              offset: Math.max(0, info.averageItemLength * info.index),
              animated: true,
            })
          }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text color={theme['c-font-label']}>
                {searchText.trim()
                  ? global.i18n.t('webdav_no_match_songs')
                  : global.i18n.t('webdav_no_scanned_songs')}
              </Text>
            </View>
          }
        />
      </View>
    )

    return (
      <View style={styles.container}>
        <DriveTabBar
          drive="onedrive"
          tabs={getDriveTabs()}
          activeTab={activeTab}
          onChangeTab={(key) => setActiveTab(key as ActiveTab)}
          onSwitchDrive={onSwitchDrive}
        />
        {activeTab === 'config' ? renderConfig() : renderList()}
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 12,
  },
  configCard: {
    paddingHorizontal: 14,
    paddingVertical: 14,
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
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 4,
    height: 38,
    paddingHorizontal: 6,
    paddingVertical: 0,
    marginTop: 6,
    fontSize: 13,
  },
  codeText: {
    marginTop: 8,
    marginBottom: 4,
    letterSpacing: 1,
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
  empty: {
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
