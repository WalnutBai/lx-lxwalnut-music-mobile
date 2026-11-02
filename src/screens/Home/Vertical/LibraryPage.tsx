import { memo, useCallback, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Dimensions,
  Easing,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import Text from '@/components/common/Text'
import StatusBar from '@/components/common/StatusBar'
import { Icon } from '@/components/common/Icon'
import { LIB } from '@/theme/sectionMetrics'
import LibraryDrawer, { type LibrarySectionItem } from './LibraryDrawer'
import LocalMusic, { type LocalMusicTab } from '../Views/LocalMusic'
import WebDAV from '../Views/WebDAV'
import OneDrive from '../Views/OneDrive'
import XiaoaiSpeaker from '../Views/XiaoaiSpeaker'

type LibraryTab = 'local' | 'webdav' | 'onedrive' | 'xiaoai'

const TABS: ReadonlyArray<{ key: LibraryTab; title: string }> = [
  { key: 'local', title: '本地音乐' },
  { key: 'webdav', title: 'WebDAV' },
  { key: 'onedrive', title: 'OneDrive' },
  { key: 'xiaoai', title: '小爱协同' },
]

let tabCache: LibraryTab | null = null

const LibraryTabShell = memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const [tab, setTab] = useState<LibraryTab>(tabCache ?? 'local')

  const selectTab = (next: LibraryTab) => {
    tabCache = next
    setTab(next)
  }

  return (
    <>
      <StatusBar />
      <View style={[styles.container, { paddingTop: statusBarHeight }]}>
        <View style={styles.header}>
          <Text size={22} color={theme['c-font']}>
            {t('bottom_nav_library')}
          </Text>
          <ScrollView
            horizontal
            style={styles.headerTabs}
            contentContainerStyle={styles.headerTabsContent}
            showsHorizontalScrollIndicator={false}
          >
            {TABS.map((item) => {
              const selected = item.key === tab
              return (
                <TouchableOpacity
                  key={item.key}
                  style={styles.headerTab}
                  activeOpacity={0.75}
                  onPress={() => selectTab(item.key)}
                >
                  <Text
                    size={selected ? 15 : 13}
                    numberOfLines={1}
                    style={[
                      styles.headerTabLabel,
                      selected ? styles.headerTabLabelActive : null,
                      {
                        borderBottomColor: selected
                          ? theme['c-primary-font-active']
                          : 'transparent',
                      },
                    ]}
                    color={selected ? theme['c-font'] : theme['c-font-label']}
                  >
                    {item.title}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </View>
        <View style={{ flex: 1 }}>
          {tab === 'local' ? <LocalMusic pillTabs /> : null}
          {tab === 'webdav' ? <WebDAV pillTabs onSwitchDrive={selectTab} /> : null}
          {tab === 'onedrive' ? <OneDrive pillTabs onSwitchDrive={selectTab} /> : null}
          {tab === 'xiaoai' ? <XiaoaiSpeaker /> : null}
        </View>
      </View>
    </>
  )
})

const LibraryDrawerShell = memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const [open, setOpen] = useState(false)
  const [platform, setPlatform] = useState<LibraryPlatformId>(platformCache ?? 'local')
  const [tab, setTab] = useState<LocalMusicTab>('all')

  const screenWidth = Dimensions.get('window').width
  const drawerWidth = useMemo(() => Math.round(screenWidth * LIB.widthRatio), [screenWidth])
  const progress = useRef(new Animated.Value(0)).current

  const animateTo = useCallback(
    (next: boolean) => {
      setOpen(next)
      Animated.timing(progress, {
        toValue: next ? 1 : 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start()
    },
    [progress]
  )

  const selectPlatform = useCallback(
    (id: string) => {
      platformCache = id as LibraryPlatformId
      setPlatform(id as LibraryPlatformId)
    },
    []
  )

  const platforms = useMemo(
    () => [
      { id: 'local', label: t('bottom_nav_library'), icon: 'music_time' },
      { id: 'webdav', label: 'WebDAV', icon: 'sd-card' },
      { id: 'onedrive', label: 'OneDrive', icon: 'download-2' },
      { id: 'xiaoai', label: t('nav_xiaoai'), icon: 'volume-higt' },
    ],
    [t]
  )

  const sections = useMemo<LibrarySectionItem[]>(
    () => [
      { id: 'all', label: t('local_music_tab_all'), icon: 'music_time' },
      { id: 'folders', label: t('local_music_tab_folders'), icon: 'add_folder' },
      { id: 'artists', label: t('local_music_tab_artists'), icon: 'music_time' },
      { id: 'albums', label: t('local_music_tab_albums'), icon: 'album' },
    ],
    [t]
  )

  const selectSection = useCallback(
    (id: string) => {
      setTab(id as LocalMusicTab)
      animateTo(false)
    },
    [animateTo]
  )

  const footerEntries = useMemo(
    () => [
      {
        id: 'config',
        label: t('local_music_tab_config'),
        onPress: () => {
          setTab('config')
          animateTo(false)
        },
      },
    ],
    [t, animateTo]
  )

  const contentTranslate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, drawerWidth],
  })
  const drawerTranslate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-drawerWidth, 0],
  })

  return (
    <>
      <StatusBar />
      <View style={styles.shell}>
        <Animated.View
          style={[
            styles.drawerLayer,
            { width: drawerWidth, paddingTop: statusBarHeight, transform: [{ translateX: drawerTranslate }] },
          ]}
        >
          <LibraryDrawer
            width={drawerWidth}
            platforms={platforms}
            currentPlatform={platform}
            onSelectPlatform={selectPlatform}
            sections={platform === 'local' ? sections : []}
            currentSection={tab}
            onSelectSection={selectSection}
            onOpenSearch={() => {}}
            showSearchEntry={false}
            footerEntries={platform === 'local' ? footerEntries : undefined}
          />
        </Animated.View>

        <Animated.View style={[styles.contentLayer, { transform: [{ translateX: contentTranslate }] }]}>
          <View style={[styles.contentInner, { marginTop: statusBarHeight }]}>
            {platform === 'local' ? (
              <LocalMusic
                activeTab={tab}
                onChangeTab={setTab}
                hideTabBar
                navIcon={
                  <TouchableOpacity
                    style={styles.hamburgerInline}
                    activeOpacity={0.7}
                    onPress={() => animateTo(true)}
                  >
                    <Icon name="menu" size={LIB.hamburger} color={theme['c-font']} />
                  </TouchableOpacity>
                }
              />
            ) : null}
            {platform === 'webdav' ? <WebDAV pillTabs onSwitchDrive={selectPlatform} /> : null}
            {platform === 'onedrive' ? <OneDrive pillTabs onSwitchDrive={selectPlatform} /> : null}
            {platform === 'xiaoai' ? <XiaoaiSpeaker /> : null}
          </View>

          {platform === 'local' ? null : (
            <TouchableOpacity
              style={[styles.hamburger, { backgroundColor: theme['c-content-background'] }]}
              activeOpacity={0.7}
              onPress={() => animateTo(!open)}
            >
              <Icon name="menu" size={LIB.hamburger} color={theme['c-font']} />
            </TouchableOpacity>
          )}
        </Animated.View>
      </View>
    </>
  )
})

type LibraryPlatformId = 'local' | 'webdav' | 'onedrive' | 'xiaoai'
let platformCache: LibraryPlatformId | null = null

export default memo(() => {
  return <LibraryTabShell />
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    marginTop: 10,
    paddingHorizontal: 16,
  },
  headerTabs: {
    flexShrink: 1,
    marginLeft: 8,
  },
  headerTabsContent: {
    alignItems: 'center',
  },
  headerTab: {
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  headerTabLabel: {
    paddingBottom: 2,
    borderBottomWidth: 2,
  },
  headerTabLabelActive: {
    fontWeight: '700',
  },
  shell: {
    flex: 1,
    overflow: 'hidden',
  },
  drawerLayer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    zIndex: 0,
  },
  contentLayer: {
    flex: 1,
    zIndex: 1,
  },
  contentInner: {
    flex: 1,
  },
  hamburgerInline: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hamburger: {
    position: 'absolute',
    left: 8,
    top: 6,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
})
