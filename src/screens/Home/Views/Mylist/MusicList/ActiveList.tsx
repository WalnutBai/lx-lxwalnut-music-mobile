import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { TouchableOpacity } from 'react-native'

import { Icon } from '@/components/common/Icon'
import { BorderWidths } from '@/theme'
import { useTheme } from '@/store/theme/hook'
import { useActiveListId, useListFetching } from '@/store/list/hook'
import listState from '@/store/list/state'
import { createStyle } from '@/utils/tools'
import { getPageScale, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useFontSize } from '@/store/common/hook'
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
    // 顶栏整行等比（与列表行同一套公式）：箭头/图标原本走 Icon 内部 3.1 大曲线
    // （车机 ≈52dp「大得离谱」），文字被 1.3 封顶。k>1 时全部 = 设计值 × k。
    // 手机（≤869dp）k=1：rawSize/fontSize 不注入，逐像素保持原状。
    const { width: windowW } = useWindowSize()
    const appFontSize = useFontSize()
    const k = getPageScale(windowW)
    const s = (v: number) => Math.round(v * k) * appFontSize
    const ft = (size: number) => (k > 1 ? setSpText(size) * k : undefined)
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
          ...(k > 1 ? { height: s(36) } : null),
          opacity: visibleBar ? 1 : 0,
          borderBottomColor: theme['c-border-background'],
        }}
      >
        <Icon
          style={k > 1 ? { ...styles.currentListIcon, paddingLeft: s(15), paddingRight: s(10) } : styles.currentListIcon}
          color={theme['c-button-font']}
          name={onBack ? 'chevron-left' : 'chevron-right'}
          size={onBack ? 18 : 12}
          rawSize={k > 1 ? Math.round((onBack ? 18 : 12) * k) : undefined}
        />
        {fetching ? <Loading color={theme['c-button-font']} style={styles.loading} /> : null}
        {onBack ? (
          <>
            <Text
              style={ft(15) ? { ...styles.backText, fontSize: ft(15) } : styles.backText}
              color={theme['c-button-font']}
            >
              返回
            </Text>
            <Text
              style={
                ft(15)
                  ? { ...styles.currentListName, fontSize: ft(15), marginHorizontal: s(8) }
                  : styles.currentListName
              }
              numberOfLines={1}
              color={theme['c-button-font']}
            >
              {currentListName}
            </Text>
          </>
        ) : (
          <Text
            style={ft(15) ? { ...styles.currentListText, fontSize: ft(15) } : styles.currentListText}
            numberOfLines={1}
            color={theme['c-button-font']}
          >
            {currentListName}
          </Text>
        )}
        <TouchableOpacity
          style={k > 1 ? { ...styles.currentListBtns, width: s(46) } : styles.currentListBtns}
          onPress={onToggleView}
        >
          <Icon
            color={theme['c-button-font']}
            name={showCover ? 'menu' : 'album'}
            rawSize={k > 1 ? Math.round(15 * k) : undefined}
          />
        </TouchableOpacity>
        <TouchableOpacity
          style={k > 1 ? { ...styles.currentListBtns, width: s(46) } : styles.currentListBtns}
          onPress={onShowSearchBar}
        >
          <Icon
            color={theme['c-button-font']}
            name="search-2"
            rawSize={k > 1 ? Math.round(15 * k) : undefined}
          />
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
