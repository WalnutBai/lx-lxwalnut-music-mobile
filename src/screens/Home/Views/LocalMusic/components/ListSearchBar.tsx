// 本地音乐库专用搜索栏 —— 完整拷贝「我的列表」原生 ListSearchBar 组件
// ⚠️ 仅此拷贝版允许差异：① placeholder 中文化（list_search_placeholder「搜索当前列表」）
//    ② 容器启用 c-content-background 背景色（杜绝透明无渲染 Bug）
// 动画（淡入 + 顶部 translateY -20→0 下滑）、布局、尺寸、配色、叉号清空、取消按钮均与原版一致
// 「我的列表」原版 ListSearchBar.tsx 保持零改动
import { useState, useRef, useCallback, useMemo, forwardRef, useImperativeHandle } from 'react'
import { Animated, View, TouchableOpacity } from 'react-native'

import Text from '@/components/common/Text'
import Input, { type InputType } from '@/components/common/Input'

import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { BorderWidths } from '@/theme'

interface SearchInputProps {
  onSearch: (keywork: string) => void
}
type SearchInputType = InputType

const SearchInput = forwardRef<SearchInputType, SearchInputProps>(({ onSearch }, ref) => {
  const t = useI18n()
  const [text, setText] = useState('')

  const handleChangeText = (text: string) => {
    setText(text)
    onSearch(text.trim())
  }

  return (
    <Input
      onChangeText={handleChangeText}
      placeholder={t('list_search_placeholder')}
      value={text}
      style={styles.input}
      // onFocus={showTipList}
      clearBtn
      ref={ref}
    />
  )
})

export interface ListSearchBarProps {
  onSearch: (keywork: string) => void
  onExitSearch: () => void
}
export interface ListSearchBarType {
  show: () => void
  hide: () => void
}

export default forwardRef<ListSearchBarType, ListSearchBarProps>(
  ({ onSearch, onExitSearch }, ref) => {
    const t = useI18n()
    // const isGetDetailFailedRef = useRef(false)
    const [visible, setVisible] = useState(false)
    const [animatePlayed, setAnimatPlayed] = useState(true)
    const animFade = useRef(new Animated.Value(0)).current
    const animTranslateY = useRef(new Animated.Value(0)).current
    const searchInputRef = useRef<SearchInputType>(null)

    const theme = useTheme()

    useImperativeHandle(ref, () => ({
      show() {
        handleShow()
        requestAnimationFrame(() => {
          searchInputRef.current?.focus()
        })
      },
      hide() {
        handleHide()
      },
    }))

    const handleShow = useCallback(() => {
      // console.log('show List')
      setVisible(true)
      setAnimatPlayed(false)
      requestAnimationFrame(() => {
        animTranslateY.setValue(-20)

        Animated.parallel([
          Animated.timing(animFade, {
            toValue: 1,
            duration: 200,
            useNativeDriver: true,
          }),
          Animated.timing(animTranslateY, {
            toValue: 0,
            duration: 200,
            useNativeDriver: true,
          }),
        ]).start(() => {
          setAnimatPlayed(true)
        })
      })
    }, [animFade, animTranslateY])

    const handleHide = useCallback(() => {
      setAnimatPlayed(false)
      Animated.parallel([
        Animated.timing(animFade, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(animTranslateY, {
          toValue: -20,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start((finished) => {
        if (!finished) return
        setVisible(false)
        setAnimatPlayed(true)
      })
    }, [animFade, animTranslateY])

    const animaStyle = useMemo(
      () => ({
        ...styles.container,
        // 实心背景（与「我的列表」页面背景同色）：搜索栏弹出时完全覆盖底部工具条，
        // 不会透过搜索框看到「按名称/列表管理」等按钮；opacity 动画到 1 = 完全不透明
        backgroundColor: theme['c-content-background'],
        borderBottomColor: theme['c-border-background'],
        opacity: animFade, // Bind opacity to animated value
        transform: [{ translateY: animTranslateY }],
      }),
      [animFade, animTranslateY, theme]
    )

    const component = useMemo(() => {
      return (
        <Animated.View style={animaStyle}>
          <View style={styles.content}>
            <SearchInput ref={searchInputRef} onSearch={onSearch} />
          </View>
          <TouchableOpacity onPress={onExitSearch} style={styles.btn}>
            <Text color={theme['c-button-font']}>{t('list_select_cancel')}</Text>
          </TouchableOpacity>
        </Animated.View>
      )
    }, [animaStyle, onSearch, onExitSearch, theme, t])

    return !visible && animatePlayed ? null : component
  }
)

const styles = createStyle({
  container: {
    flex: 1,
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
    flexDirection: 'row',
    paddingLeft: 10,
    borderBottomWidth: BorderWidths.normal,
  },
  content: {
    flexDirection: 'row',
    flex: 1,
  },
  input: {
    height: '100%',
  },
  btn: {
    // flex: 1,
    paddingLeft: 15,
    paddingRight: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
