import { memo, useRef, useState } from 'react'
import { View, TouchableOpacity } from 'react-native'
import Input, { type InputType } from '@/components/common/Input'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { getIconSize, getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useTheme } from '@/store/theme/hook'
import { useNavActiveId } from '@/store/common/hook'
import { getSearchPlaceholder, getSearchScope } from '@/core/contextSearch'

const GlobalSearch = () => {
  const theme = useTheme()
  const navId = useNavActiveId()
  const scope = getSearchScope(navId)
  const [text, setText] = useState('')
  const inputRef = useRef<InputType>(null)
  // 阻尼页缩放（见 getPageScaleSoft）：手机 k=1 逐像素不变，大屏 ≈1.45。
  // 搜索框原为静态尺寸（高 32 / 最大宽 220 / 字号 1.3 封顶），整页放大后
  // 相对过小；宽高/字号/图标全部 ×k 与页面比例保持一致
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  const handleSearch = () => {
    const searchText = text.trim()
    if (!searchText) return

    if (scope === 'online') global.app_event.triggerSearch(searchText)
    else global.app_event.triggerContextSearch(scope, searchText)
    setText('')
    inputRef.current?.blur()
  }

  return (
    <View style={[styles.container, { paddingRight: s(10), maxWidth: s(220) }]}>
      <Input
        ref={inputRef}
        placeholder={getSearchPlaceholder(scope)}
        value={text}
        onChangeText={setText}
        onSubmitEditing={handleSearch}
        size={Math.round(14 * k)}
        style={{
          ...styles.input,
          backgroundColor: theme['c-primary-input-background'],
          height: s(32),
          paddingRight: s(30),
        }}
      />
      <TouchableOpacity
        style={[styles.searchBtn, { right: s(15), paddingHorizontal: s(5) }]}
        onPress={handleSearch}
      >
        <Icon
          name="search-2"
          color={theme['c-font-label']}
          rawSize={Math.round(getIconSize(18) * k)}
        />
      </TouchableOpacity>
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingRight: 10,
    maxWidth: 220,
  },
  input: {
    height: 32,
    paddingRight: 30,
  },
  searchBtn: {
    position: 'absolute',
    right: 15,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 5,
  },
})

export default memo(GlobalSearch)
