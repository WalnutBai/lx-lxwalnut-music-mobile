import { memo, useRef } from 'react'
import { StyleSheet, TextInput as RNTextInput, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { getIconSize } from '@/utils/pixelRatio'
import { useSurface, useTheme } from '@/store/theme/hook'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
import { useLocale } from '@/lang/i18n'
import { localizeZhTw } from '@/lang/zhTw'

export interface DetailSearchBarProps {
  placeholder: string
  value: string
  onChangeText: (text: string) => void
}

export default memo(({ placeholder, value, onChangeText }: DetailSearchBarProps) => {
  useLocale()
  const theme = useTheme()
  const surface = useSurface()
  const customFontFamily = theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined
  const inputRef = useRef<RNTextInput>(null)

  return (
    <View
      style={[
        styles.box,
        {
          backgroundColor: surface.surface,
          borderColor: surface.border,
          borderWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <Icon name="search-2" rawSize={getIconSize(15)} color={theme['c-font-label']} />
      <RNTextInput
        ref={inputRef}
        style={[
          styles.input,
          { color: theme['c-font'] },
          customFontFamily ? { fontFamily: customFontFamily } : null,
        ]}
        placeholder={localizeZhTw(placeholder)}
        placeholderTextColor={theme['c-font-label']}
        placeholderTextStyle={customFontFamily ? { fontFamily: customFontFamily } : undefined}
        value={value}
        returnKeyType="search"
        onChangeText={onChangeText}
      />
      {value ? (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => onChangeText('')}
          style={styles.sideBtn}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="清除"
        >
          <Icon name="close" rawSize={getIconSize(12)} color={theme['c-font-label']} />
        </TouchableOpacity>
      ) : null}
    </View>
  )
})

const styles = createStyle({
  box: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 34,
    borderRadius: 999,
    paddingHorizontal: 12,
  },
  input: {
    flex: 1,
    height: '100%',
    marginLeft: 8,
    padding: 0,
    fontSize: 14,
  },
  sideBtn: {
    paddingLeft: 6,
  },
})
