import { memo, useRef, useState } from 'react'
import { StyleSheet, View, TouchableOpacity } from 'react-native'
import Input, { type InputType } from '@/components/common/Input'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { getIconSize, getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useNavActiveId } from '@/store/common/hook'
import { getSearchPlaceholder, getSearchScope } from '@/core/contextSearch'
import { useToolPage } from '@/core/toolOverlay'

const GlobalSearch = () => {
  const theme = useTheme()
  const surface = useSurface()
  const navId = useNavActiveId()
  /*
    ⚠️ 设置页现在是**工具层**（`ToolOverlay`）盖在当前 nav 上的，`navActiveId` 可能还是
    下面那一页（比如 `nav_love`），于是 scope 判成 `online`、placeholder 变成「搜索歌曲」。
    用户 2026-11-04 报的就是这个：「我在设置界面，却显示搜索某个歌曲」。
    工具层开着设置时，直接按设置 scope 走（优先级高于 nav）。
  */
  const toolPage = useToolPage()
  const scope = toolPage === 'setting' ? 'setting' : getSearchScope(navId)
  const [text, setText] = useState('')
  const inputRef = useRef<InputType>(null)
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
          backgroundColor: surface.surface,
          borderColor: surface.border,
          borderWidth: StyleSheet.hairlineWidth,
          height: s(32),
          paddingLeft: s(12),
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
    borderRadius: 999,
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
