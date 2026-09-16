import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { TouchableOpacity } from 'react-native'

import { Icon } from '@/components/common/Icon'
import { BorderWidths } from '@/theme'
import { useTheme } from '@/store/theme/hook'
import { useActiveListId, useListFetching } from '@/store/list/hook'
import listState from '@/store/list/state'
import { createStyle } from '@/utils/tools'
import { getListPrevSelectId } from '@/utils/data'
import { setActiveList } from '@/core/list'
import Text from '@/components/common/Text'
import { LIST_IDS } from '@/config/constant'
import Loading from '@/components/common/Loading'
import { useSettingValue } from '@/store/setting/hook'

export interface ActiveListProps {
  onShowSearchBar: () => void
  onScrollToTop: () => void
  showCover: boolean
  onToggleView: () => void
  onBack?: () => void
}
export interface ActiveListType {
  setVisibleBar: (visible: boolean) => void
}

export default forwardRef<ActiveListType, ActiveListProps>(
  ({ onShowSearchBar, onScrollToTop, showCover, onToggleView, onBack }, ref) => {
    const theme = useTheme()
    const currentListId = useActiveListId()
    const fetching = useListFetching(currentListId)
    const langId = useSettingValue('common.langId')
    const currentListName = useMemo(() => {
      switch (currentListId) {
        case LIST_IDS.TEMP:
          return global.i18n.t('list_name_temp')
        case LIST_IDS.DEFAULT:
          return global.i18n.t('list_name_default')
        case LIST_IDS.LOVE:
          return global.i18n.t('list_name_love')
        default:
          return listState.allList.find((l) => l.id === currentListId)?.name ?? ''
      }
    }, [currentListId, langId])
    const [visibleBar, setVisibleBar] = useState(true)

    useImperativeHandle(ref, () => ({
      setVisibleBar(visible) {
        setVisibleBar(visible)
      },
    }))

    const showList = () => {
      global.app_event.changeLoveListVisible(true)
    }

    useEffect(() => {
      let cancelled = false
      void getListPrevSelectId().then((id) => {
        // 组件已卸载（例如用户已返回卡片总览）时不要再写入：
        // 这个异步结果若迟到，会把 activeListId 改回上一个列表，
        // 触发 FlatListUI 重新进入列表详情，表现为「返回后又自己跳回列表」。
        if (cancelled) return
        setActiveList(id)
      })
      return () => {
        cancelled = true
      }
    }, [])

    return (
      <TouchableOpacity
        onPress={() => {
          if (onBack) {
            console.log(`[ActiveList] 返回按钮点击 -> 调用 onBack`)
            onBack()
          } else {
            console.log(`[ActiveList] 返回按钮点击 -> 调用 showList（无 onBack）`)
            showList()
          }
        }}
        onLongPress={onScrollToTop}
        style={{
          ...styles.currentList,
          opacity: visibleBar ? 1 : 0,
          borderBottomColor: theme['c-border-background'],
        }}
      >
        <Icon
          style={styles.currentListIcon}
          color={theme['c-button-font']}
          name={onBack ? 'chevron-left' : 'chevron-right'}
          size={onBack ? 18 : 12}
        />
        {fetching ? <Loading color={theme['c-button-font']} style={styles.loading} /> : null}
        {onBack ? (
          <>
            <Text style={styles.backText} color={theme['c-button-font']}>
              返回
            </Text>
            <Text style={styles.currentListName} numberOfLines={1} color={theme['c-button-font']}>
              {currentListName}
            </Text>
          </>
        ) : (
          <Text style={styles.currentListText} numberOfLines={1} color={theme['c-button-font']}>
            {currentListName}
          </Text>
        )}
        <TouchableOpacity style={styles.currentListBtns} onPress={onToggleView}>
          <Icon color={theme['c-button-font']} name={showCover ? 'menu' : 'album'} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.currentListBtns} onPress={onShowSearchBar}>
          <Icon color={theme['c-button-font']} name="search-2" />
        </TouchableOpacity>
      </TouchableOpacity>
    )
  }
)

const styles = createStyle({
  currentList: {
    flexDirection: 'row',
    paddingRight: 2,
    height: 36,
    alignItems: 'center',
    borderBottomWidth: BorderWidths.normal,
    // backgroundColor: 'rgba(0,0,0,0.2)',
  },
  currentListIcon: {
    paddingLeft: 15,
    paddingRight: 10,
    // paddingTop: 10,
    // paddingBottom: 0,
  },
  backText: {
    flexShrink: 0,
  },
  currentListName: {
    flex: 1,
    marginHorizontal: 8,
    textAlign: 'center',
  },
  currentListText: {
    flex: 1,
    // minWidth: 70,
    // paddingLeft: 10,
    paddingRight: 10,
    // paddingTop: 10,
    // paddingBottom: 10,
  },
  loading: {
    marginRight: 5,
  },
  currentListBtns: {
    width: 46,
    justifyContent: 'center',
    alignItems: 'center',
    height: '100%',
    // backgroundColor: 'rgba(0,0,0,0.2)',
  },
})
