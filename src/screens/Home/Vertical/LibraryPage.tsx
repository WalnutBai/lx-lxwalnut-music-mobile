/**
 * 样式四「乐库」页（2026-10-03，仅样式四生效，其它样式完全不走这里）
 *
 * 聚合界面：顶部四选项为纯文字 Tab（2026-10-04 由胶囊改为普通文字 Tab，仅这 4 个），
 * 选中态 = 字号 13→15 + 加粗 + 下划线（下划线色沿用全 App 选中下划线口径 c-primary-font-active）。
 * ⚠️ 各子页内部 Tab（本地音乐 歌曲/专辑…、WebDAV 列表/文件列表/配置、OneDrive 配置/列表、
 *    小爱协同 列表/配置）仍走 pillTabs 胶囊模式，不要再去胶囊。
 * Tab 项：本地音乐 / WebDAV / OneDrive / 小爱协同，点击切换下方对应内容页，四模块同页整合。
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
            Tab 为纯文字（无胶囊底）：选中=大一号+加粗+下划线；窄屏时 Tab 区横向滑动兜底。 */}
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
                  {/* 选中态：字号 13→15 + 加粗 + 下划线（下划线颜色沿用全 App 选中下划线口径
                      c-primary-font-active，与歌单排序 Tab、本地音乐 Tab 同一套） */}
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
        {/* 内容页：随 Tab 切换（点击直接条件渲染，无预加载无串台） */}
        <View style={{ flex: 1 }}>
          {/* 仅顶部 4 个标题级 Tab 改为纯文字；各子页内部 Tab 仍保持原有胶囊样式 */}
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
  // 标题级 Tab 区：宽度由内容决定，跟在标题后面；窄屏放不下时收缩并可横向滑动兜底
  // ⚠️ 不能用 flex:1 + flexGrow:0（basis 0% + 不放大 = 宽度恒 0，Tab 直接消失）
  headerTabs: {
    flexShrink: 1,
    marginLeft: 8,
  },
  headerTabsContent: {
    alignItems: 'center',
  },
  // 标题级 Tab：纯文字，无胶囊底（选中靠加粗+大一号+下划线表达）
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
})
