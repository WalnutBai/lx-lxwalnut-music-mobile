import { memo, useRef, useState } from 'react'
import { View, TouchableOpacity } from 'react-native'
import Input, { type InputType } from '@/components/common/Input'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useNavActiveId } from '@/store/common/hook'
import { getSearchPlaceholder, getSearchScope } from '@/core/contextSearch'

const GlobalSearch = () => {
  const theme = useTheme()
  const navId = useNavActiveId()
  const scope = getSearchScope(navId)
  const [text, setText] = useState('')
  const inputRef = useRef<InputType>(null)

  const handleSearch = () => {
    const searchText = text.trim()
    if (!searchText) return

    if (scope === 'online') global.app_event.triggerSearch(searchText)
    else global.app_event.triggerContextSearch(scope, searchText)
    setText('')
    inputRef.current?.blur()
  }

  return (
    <View style={styles.container}>
      <Input
        ref={inputRef}
        placeholder={getSearchPlaceholder(scope)}
        value={text}
        onChangeText={setText}
        onSubmitEditing={handleSearch}
        style={{ ...styles.input, backgroundColor: theme['c-primary-input-background'] }}
      />
      <TouchableOpacity style={styles.searchBtn} onPress={handleSearch}>
        <Icon name="search-2" color={theme['c-font-label']} size={18} />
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
