import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { SheetFrame, useSheetPalette } from '@/components/common/menu/sheetKit'
import { useWindowSize } from '@/utils/hooks'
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

const groupTitleOf = (item: ContextSearchResult) =>
  item.kind === 'setting' ? item.subtitle.replace(/^位于\s*/, '') : ''

export default memo(() => {
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const { s, palette } = useSheetPalette()
  const { height: windowHeight } = useWindowSize()
  const sheetHeight = Math.floor((windowHeight || 844) * 0.82)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ContextSearchResult[]>([])

  useEffect(() => {
    const handleSearch = (scope: Exclude<ContextSearchScope, 'online'>, text: string) => {
      setQuery(text)
      void searchContext(scope, text).then((items) => {
        setResults(items)
        panelRef.current?.setVisible(true)
      })
    }
    global.app_event.on('triggerContextSearch', handleSearch)
    return () => global.app_event.off('triggerContextSearch', handleSearch)
  }, [])

  const close = useCallback(() => {
    panelRef.current?.setVisible(false)
  }, [])

  const handlePress = useCallback(
    (item: ContextSearchResult) => {
      close()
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
          if (item.groupId === 'theme') {
            setNavActiveId('nav_theme')
            return
          }
          setNavActiveId('nav_setting')
          requestAnimationFrame(() => global.app_event.openSettingGroup(item.groupId))
      }
    },
    [close]
  )

  const groups = useMemo(() => {
    const map = new Map<string, ContextSearchResult[]>()
    for (const item of results) {
      const title = groupTitleOf(item)
      const list = map.get(title)
      if (list) list.push(item)
      else map.set(title, [item])
    }
    return Array.from(map, ([title, items]) => ({ title, items }))
  }, [results])

  return (
    <AnimatedSlideUpPanel
      ref={panelRef}
      height={sheetHeight}
      inline
      onHide={() => {
        setResults([])
      }}
    >
      <SheetFrame
        title="搜索结果"
        onDragClose={close}
        fill
        right={
          <Pressable
            onPress={close}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="关闭搜索结果"
            style={{
              width: s(30),
              height: s(30),
              borderRadius: s(15),
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: palette.chip,
            }}
          >
            <Icon name="close" size={14} color={palette.fg2} />
          </Pressable>
        }
      >
        <Text
          size={12}
          color={palette.fg2}
          numberOfLines={1}
          style={{ textAlign: 'center', marginBottom: s(10) }}
        >
          {`“${query}” · 共 ${results.length} 条`}
        </Text>

        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: s(16), paddingBottom: s(24) }}
        >
          {groups.map((group) => (
            <View key={group.title || 'other'} style={{ marginBottom: s(18) }}>
              {group.title ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: s(8),
                    paddingBottom: s(10),
                  }}
                >
                  <View
                    style={{
                      width: s(2),
                      height: s(12),
                      borderRadius: s(2),
                      backgroundColor: palette.accent,
                    }}
                  />
                  <Text size={12} color={palette.fg} style={{ fontWeight: '700' }}>
                    {group.title}
                  </Text>
                  <View style={{ flexGrow: 1 }} />
                  <Text size={12} color={palette.fg2} style={{ fontWeight: '600' }}>
                    {group.items.length}
                  </Text>
                </View>
              ) : null}

              <View
                style={{
                  borderRadius: s(16),
                  backgroundColor: palette.card,
                  overflow: 'hidden',
                }}
              >
                {group.items.map((item) => (
                  <Pressable
                    key={item.key}
                    onPress={() => {
                      handlePress(item)
                    }}
                    accessibilityRole="button"
                    style={({ pressed }) => ({
                      height: s(60),
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: s(10),
                      paddingHorizontal: s(16),
                      backgroundColor: pressed ? palette.chip : 'transparent',
                    })}
                  >
                    <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
                      <Text
                        size={14}
                        color={palette.fg}
                        numberOfLines={1}
                        style={{ fontWeight: '500' }}
                      >
                        {item.title}
                      </Text>
                      {item.subtitle ? (
                        <Text
                          size={12}
                          color={palette.fg2}
                          numberOfLines={1}
                          style={{ marginTop: s(3) }}
                        >
                          {item.subtitle}
                        </Text>
                      ) : null}
                    </View>
                    <Icon name="chevron-right" size={14} color={palette.fg2} />
                  </Pressable>
                ))}
              </View>
            </View>
          ))}

          {results.length === 0 ? (
            <View style={{ alignItems: 'center', paddingVertical: s(56), gap: s(14) }}>
              <View
                style={{
                  width: s(66),
                  height: s(66),
                  borderRadius: s(33),
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: palette.card,
                }}
              >
                <Icon name="search-2" size={26} color={palette.fg2} />
              </View>
              <Text size={13} color={palette.fg2}>
                没有找到匹配内容
              </Text>
            </View>
          ) : null}
        </ScrollView>
      </SheetFrame>
    </AnimatedSlideUpPanel>
  )
})
