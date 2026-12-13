import { memo, useRef, useState } from 'react'
import { StyleSheet, View, TouchableOpacity } from 'react-native'
import Input, { type InputType } from '@/components/common/Input'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { getIconSize, getPageScaleSoft, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useNavActiveId } from '@/store/common/hook'
import { getSearchPlaceholder, getSearchScope } from '@/core/contextSearch'
import { useToolPage } from '@/core/toolOverlay'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  full?: boolean
}

const GlobalSearch = ({ full = false }: Props) => {
  const theme = useTheme()
  const surface = useSurface()
  const navId = useNavActiveId()
  const toolPage = useToolPage()
  const scope = toolPage === 'setting' ? 'setting' : getSearchScope(navId)
  const [text, setText] = useState('')
  const inputRef = useRef<InputType>(null)
  const { width } = useWindowSize()
  const { ak } = useAk()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  const isSetting = full || scope === 'setting'
  const boxH = s(isSetting ? 36 : 32)
  const radius = s(isSetting ? 10 : 999)

  const handleSearch = () => {
    const searchText = text.trim()
    if (!searchText) return

    if (scope === 'online') global.app_event.triggerSearch(searchText)
    else global.app_event.triggerContextSearch(scope, searchText)
    setText('')
    inputRef.current?.blur()
  }

  return (
    <View
      style={[
        styles.container,
        full
          ? { width: '100%', paddingRight: 0, maxWidth: undefined, flex: undefined }
          : { paddingRight: s(10), maxWidth: s(156), minWidth: s(110) },
      ]}
    >
      <Input
        ref={inputRef}
        placeholder={getSearchPlaceholder(scope)}
        value={text}
        onChangeText={setText}
        onSubmitEditing={handleSearch}
        size={Math.round(14 * k)}
        style={{
          ...styles.input,
          backgroundColor: isSetting ? ak.tile : surface.surface,
          borderColor: isSetting ? ak.border : surface.border,
          borderWidth: StyleSheet.hairlineWidth,
          height: boxH,
          borderRadius: radius,
          paddingLeft: s(isSetting ? 34 : 12),
          paddingRight: s(isSetting ? 12 : 30),
        }}
      />

      {isSetting ? (
        <>
          <View style={[styles.leftIcon, { left: s(11) }]} pointerEvents="none">
            <Icon name="search-2" color={ak.fgMuted} rawSize={s(14)} />
          </View>
        </>
      ) : (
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
      )}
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
  leftIcon: {
    position: 'absolute',
    height: '100%',
    justifyContent: 'center',
  },
})

export default memo(GlobalSearch)
