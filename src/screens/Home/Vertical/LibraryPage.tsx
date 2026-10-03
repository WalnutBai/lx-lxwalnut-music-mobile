/**
 * 样式四「乐库」页（2026-10-03，仅样式四生效，其它样式完全不走这里）
 *
 * 聚合界面：顶部四选项嵌套胶囊 Tab（样式与榜单顶部平台胶囊一致，大胶囊包小胶囊），
 * Tab 项：本地音乐 / WebDAV / OneDrive / 小爱系统，点击切换下方对应内容页，四模块同页整合。
 * 原 Web播放器入口已移除（暂不放置至其它页面）；原卡片网格废弃。
 *
 * Tab 选中态会话级记忆（模块级缓存，杀 App 重置为本地音乐）。
 * 复用清单：LocalMusic / WebDAV / OneDrive / XiaoaiSpeaker。
 */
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

/** 会话级缓存：切底部 Tab 卸载重挂后保持选中（同 MyPage sourceCache 口径，杀 App 重置） */
let tabCache: LibraryTab | null = null

export default memo(() => {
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
        {/* 标题行：大标题「乐库」+ 四个 Tab 直接跟在标题后面同一行显示（作为标题级 Tab），
            与搜索/榜单/我的页标题行同位（状态栏下 10 起）。
            Tab 胶囊：高 32、左右内边距落在高亮层内部（宽=文字+padding，两端半圆，防圆球）；
            未选中显式 transparent 防 RN Android 方形胶囊；窄屏时 Tab 区横向滑动兜底。 */}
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
                  style={[
                    styles.headerTab,
                    {
                      backgroundColor: selected
                        ? theme['c-content-background']
                        : 'transparent',
                    },
                  ]}
                  activeOpacity={0.75}
                  onPress={() => selectTab(item.key)}
                >
                  <Text
                    size={13}
                    numberOfLines={1}
                    color={selected ? theme['c-font'] : theme['c-font-label']}
                  >
                    {item.title}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </View>
        {/* 内容页：随 Tab 切换（点击直接条件渲染，无预加载无串台） */}
        <View style={{ flex: 1 }}>
          {tab === 'local' ? <LocalMusic pillTabs /> : null}
          {tab === 'webdav' ? <WebDAV pillTabs /> : null}
          {tab === 'onedrive' ? <OneDrive pillTabs /> : null}
          {tab === 'xiaoai' ? <XiaoaiSpeaker pillTabs /> : null}
        </View>
      </View>
    </>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  // 大标题行：marginTop 10 + minHeight 36 与其它三页标题行完全同位；右侧为标题级 Tab
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    marginTop: 10,
    paddingHorizontal: 16,
  },
  // 标题级 Tab 区：占标题右侧剩余宽度，窄屏可横向滑动兜底
  headerTabs: {
    flex: 1,
    marginLeft: 8,
    flexGrow: 0,
  },
  headerTabsContent: {
    alignItems: 'center',
  },
  // 标题级 Tab 胶囊：高亮层自带左右内边距（宽=文字+padding，两端半圆防圆球）
  headerTab: {
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 17,
    justifyContent: 'center',
  },
})
