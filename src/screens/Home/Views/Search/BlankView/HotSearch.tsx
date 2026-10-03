import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { ActivityIndicator, ScrollView, View } from 'react-native'
import { type Source, type InitState } from '@/store/hotSearch/state'
import Button from '@/components/common/Button'
import { getList } from '@/core/hotSearch'
import Text from '@/components/common/Text'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { Icon } from '@/components/common/Icon'
import { getIconSize } from '@/utils/pixelRatio'

interface ListProps {
  onSearch: (keyword: string) => void
}
export interface HotSearchType {
  show: (source: Source) => void
}

export type List = NonNullable<InitState['sourceList'][keyof InitState['sourceList']]>

/** 会话级缓存：搜索页反复进入/卸载重挂时不丢数据，数据未变则零更新（榜单封面固定缓存同款思路） */
const listCache = new Map<Source, List>()

const isSameList = (a: List, b: List) =>
  a.length === b.length && a.every((word, index) => word === b[index])

const ListItem = ({
  keyword,
  onSearch,
}: {
  keyword: string
  onSearch: (keyword: string) => void
}) => {
  const theme = useTheme()
  return (
    <Button
      style={{ ...styles.button, backgroundColor: theme['c-button-background'] }}
      onPress={() => {
        onSearch(keyword)
      }}
    >
      <Text color={theme['c-button-font']} size={12}>
        {keyword}
      </Text>
    </Button>
  )
}

export default forwardRef<HotSearchType, ListProps>((props, ref) => {
  const sourceRef = useRef<Source>('all')
  // 挂载即从缓存同步取值：首帧就有数据，不再「先空后蹦」
  const [list, setList] = useState<List>(() => listCache.get(sourceRef.current) ?? [])
  const listRef = useRef<List>(list)
  const [loading, setLoading] = useState(false)
  const t = useI18n()
  const theme = useTheme()
  const isUnmountedRef = useRef(false)

  useEffect(() => {
    isUnmountedRef.current = false
    return () => {
      isUnmountedRef.current = true
    }
  }, [])

  const applyList = (words: List) => {
    // 数据与当前一致：不触发任何更新
    if (isSameList(listRef.current, words)) return
    listRef.current = words
    setList(words)
  }

  const load = (source: Source, refresh = false) => {
    const cached = listCache.get(source)
    // 缓存命中且非手动刷新：直接展示缓存，不转 loading、不发请求、数据不变零更新
    if (!refresh && cached) {
      sourceRef.current = source
      applyList(cached)
      return
    }
    if (sourceRef.current !== source) {
      listRef.current = cached ?? []
      setList(listRef.current)
    }
    sourceRef.current = source
    setLoading(true)
    void getList(source, refresh)
      .then((words) => {
        if (isUnmountedRef.current) return
        if (words.length) listCache.set(source, words)
        if (refresh && words.length && isSameList(listRef.current, words)) {
          toast('今日暂无更多热门搜索')
        }
        applyList(words)
      })
      .finally(() => {
        if (!isUnmountedRef.current) setLoading(false)
      })
  }

  useImperativeHandle(ref, () => ({ show: (source) => load(source) }), [])

  return list.length || loading ? (
    <ScrollView>
      <View style={styles.titleRow}>
        <Text size={14}>{t('search_hot_search')}</Text>
        <Button
          style={styles.refreshButton}
          disabled={loading}
          onPress={() => load(sourceRef.current, true)}
        >
          {loading ? (
            <ActivityIndicator size="small" color={theme['c-font-label']} />
          ) : (
            <Icon name="list-loop" rawSize={getIconSize(15)} color={theme['c-font-label']} />
          )}
          <Text size={11} color={theme['c-font-label']}>
            {t('search_hot_search_refresh')}
          </Text>
        </Button>
      </View>
      <View style={styles.list}>
        {list.map((keyword) => (
          <ListItem keyword={keyword} key={keyword} onSearch={props.onSearch} />
        ))}
      </View>
    </ScrollView>
  ) : null
})

const styles = createStyle({
  titleRow: {
    paddingTop: 15,
    flexDirection: 'row',
    alignItems: 'center',
  },
  refreshButton: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginLeft: 8,
    paddingHorizontal: 8,
  },
  list: {
    // paddingLeft: 15,
    // paddingRight: 15,
    flexDirection: 'row',
    flexWrap: 'wrap',
    // paddingBottom: 15,
  },
  button: {
    textAlign: 'center',
    paddingLeft: 10,
    paddingRight: 10,
    paddingTop: 5,
    paddingBottom: 5,
    borderRadius: 4,
    marginRight: 10,
    marginTop: 8,
  },
})
