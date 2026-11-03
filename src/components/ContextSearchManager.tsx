import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, StyleSheet, TouchableOpacity, View } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { playList } from '@/core/player/player'
import { overwriteListMusics } from '@/core/list'
import { LIST_IDS } from '@/config/constant'
import { playSongs } from '@/screens/Home/Views/LocalMusic/utils'
import { setNavActiveId } from '@/core/common'
import {
  searchContext,
  type ContextSearchResult,
  type ContextSearchScope,
} from '@/core/contextSearch'

export default memo(() => {
  const theme = useTheme()
  const modalRef = useRef<ModalType>(null)
  const [title, setTitle] = useState('搜索结果')
  const [results, setResults] = useState<ContextSearchResult[]>([])

  useEffect(() => {
    const handleSearch = (scope: Exclude<ContextSearchScope, 'online'>, query: string) => {
      setTitle(`“${query}”的搜索结果`)
      void searchContext(scope, query).then((items) => {
        setResults(items)
        modalRef.current?.setVisible(true)
      })
    }
    global.app_event.on('triggerContextSearch', handleSearch)
    return () => global.app_event.off('triggerContextSearch', handleSearch)
  }, [])

  const handlePress = useCallback((item: ContextSearchResult) => {
    modalRef.current?.setVisible(false)
    switch (item.kind) {
      case 'mylist-song':
        void playList(item.listId, item.index)
        void global.app_event.jumpListPosition()
        return
      case 'local-song':
        setNavActiveId('nav_local_music')
        void playSongs(item.songs, item.index)
        return
      case 'local-folder':
      case 'local-album':
      case 'local-artist':
        setNavActiveId('nav_local_music')
        requestAnimationFrame(() =>
          global.app_event.openLocalMusicSearchResult(item.kind, item.value)
        )
        return
      case 'webdav-song':
      case 'onedrive-song':
        setNavActiveId(item.kind === 'webdav-song' ? 'nav_webdav' : 'nav_onedrive')
        void overwriteListMusics(LIST_IDS.TEMP, item.songs).then(() =>
          playList(LIST_IDS.TEMP, item.index)
        )
        return
      case 'setting':
        /*
          2026-11-02：「主题与布局」已从设置页移出、变成侧栏独立页（`nav_theme`），
          所以主题相关的搜索结果直接切到那一页；其余的仍进设置详情层。
        */
        if (item.groupId === 'theme') {
          setNavActiveId('nav_theme')
          return
        }
        setNavActiveId('nav_setting')
        requestAnimationFrame(() => global.app_event.openSettingGroup(item.groupId))
    }
  }, [])

  return (
    <Modal ref={modalRef} bgHide={true} bgColor="rgba(0,0,0,0.38)">
      <View style={styles.center}>
        <View style={[styles.panel, { backgroundColor: theme['c-popup-background'] }]}>
          <View style={styles.header}>
            <Text size={17} weight="600" numberOfLines={1} style={styles.headerTitle}>
              {title}
            </Text>
            <TouchableOpacity
              style={styles.close}
              onPress={() => modalRef.current?.setVisible(false)}
              accessibilityLabel="关闭搜索结果"
            >
              <Icon name="close" size={16} color={theme['c-font-label']} />
            </TouchableOpacity>
          </View>
          <FlatList
            data={results}
            keyExtractor={(item) => item.key}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.row}
                onPress={() => handlePress(item)}
                activeOpacity={0.65}
              >
                {'image' in item && item.image ? (
                  <Image url={item.image} style={styles.cover} />
                ) : (
                  <View style={[styles.cover, styles.placeholder]}>
                    <Icon name="search-2" size={18} color={theme['c-font-label']} />
                  </View>
                )}
                <View style={styles.info}>
                  <Text size={15} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text size={12} color={theme['c-font-label']} numberOfLines={2}>
                    {item.subtitle}
                  </Text>
                </View>
                <Icon name="chevron-right" size={15} color={theme['c-font-label']} />
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              <Text color={theme['c-font-label']} style={styles.empty}>
                没有找到匹配内容
              </Text>
            }
          />
        </View>
      </View>
    </Modal>
  )
})

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 60 },
  // 去掉 elevation：Android 圆角轮廓近似成多边形，面板里会渗出方形暗斑
  panel: { maxHeight: '80%', borderRadius: 14, overflow: 'hidden' },
  header: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.25)',
  },
  headerTitle: { flex: 1 },
  close: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  row: {
    minHeight: 70,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.18)',
  },
  cover: { width: 48, height: 48, borderRadius: 7, marginRight: 11 },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(128,128,128,0.12)',
  },
  info: { flex: 1, gap: 4, marginRight: 8 },
  empty: { textAlign: 'center', padding: 30 },
})
