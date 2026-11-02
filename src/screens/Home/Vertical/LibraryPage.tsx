import { memo, useState } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import Text from '@/components/common/Text'
import StatusBar from '@/components/common/StatusBar'

import LocalMusic from '../Views/LocalMusic'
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

type LibraryPlatformId = 'local' | 'webdav' | 'onedrive' | 'xiaoai'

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
