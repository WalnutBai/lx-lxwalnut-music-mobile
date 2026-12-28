import { useRef, useImperativeHandle, forwardRef, useCallback } from 'react'
import { TextInput, View, TouchableOpacity, StyleSheet, type TextInputProps } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { setSpText } from '@/utils/pixelRatio'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
import { useLocale } from '@/lang/i18n'
import { localizeZhTw } from '@/lang/zhTw'

const styles = createStyle({
  content: {
    flexDirection: 'row',
    // backgroundColor: 'rgba(0,0,0,0.1)',
    flexGrow: 1,
    flexShrink: 1,
    // height: 38,
    alignItems: 'center',
    // paddingRight: 5,
  },
  input: {
    // backgroundColor: 'rgba(0,0,0,0.1)',
    // backgroundColor: 'white',
    borderRadius: 2,
    paddingTop: 0,
    paddingBottom: 0,
    height: 32,
    paddingLeft: 5,
    paddingRight: 0,
    flexGrow: 1,
    flexShrink: 1,
    // height: '100%',
    // width: '100%',
    fontSize: 14,
  },
  clearBtnContent: {
    flexGrow: 0,
    flexShrink: 0,
  },
  clearBtn: {
    height: '70%',
    paddingLeft: 5,
    paddingRight: 5,
    justifyContent: 'center',
    // backgroundColor: 'rgba(0,0,0,0.2)',
  },
})

export interface InputProps extends TextInputProps {
  onChangeText?: (value: string) => void
  onClearText?: () => void
  clearBtn?: boolean
  size?: number
}

export interface InputType {
  blur: () => void
  focus: () => void
  clear: () => void
  isFocused: () => boolean
}

export default forwardRef<InputType, InputProps>(
  ({ onChangeText, onClearText, clearBtn, style, size = 14, ...props }, ref) => {
    const inputRef = useRef<TextInput>(null)
    useLocale()
    const theme = useTheme()
    const customFontFamily = theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined

    useImperativeHandle(ref, () => ({
      blur() {
        inputRef.current?.blur()
      },
      focus() {
        inputRef.current?.focus()
      },
      clear() {
        inputRef.current?.clear()
      },
      isFocused() {
        return inputRef.current?.isFocused() ?? false
      },
    }))

    //     toValue: 1,
    //     duration: 200,
    //     useNativeDriver: true,
    //   }).start()
    // }, [scaleClearBtn])
    //     toValue: 0,
    //     duration: 200,
    //     useNativeDriver: true,
    //   }).start()
    // }, [scaleClearBtn])

    const clearText = useCallback(() => {
      inputRef.current?.clear()
      // hideClearBtn()
      onChangeText?.('')
      onClearText?.()
    }, [onChangeText, onClearText])

    const changeText = useCallback(
      (text: string) => {
        //   showClearBtn()
        // } else {
        //   hideClearBtn()
        // }
        onChangeText?.(text)
      },
      [onChangeText]
    )

    return (
      <View style={styles.content}>
        <TextInput
          autoCapitalize="none"
          onChangeText={changeText}
          autoComplete="off"
          style={StyleSheet.compose(
            {
              ...styles.input,
              color: theme['c-font'],
              fontSize: setSpText(size),
              ...(customFontFamily ? { fontFamily: customFontFamily } : null),
            },
            style
          )}
          placeholderTextColor={theme['c-primary-dark-100-alpha-600']}
          placeholderTextStyle={customFontFamily ? { fontFamily: customFontFamily } : undefined}
          selectionColor={theme['c-primary-light-100-alpha-300']}
          ref={inputRef}
          {...props}
          placeholder={
            typeof props.placeholder === 'string'
              ? localizeZhTw(props.placeholder)
              : props.placeholder
          }
        />
        {/* <View style={styles.clearBtnContent}>
      <Animated.View style={{ ...styles.clearBtnContent, transform: [{ scale: scaleClearBtn }] }}> */}
        {clearBtn ? (
          <View style={styles.clearBtnContent}>
            <TouchableOpacity style={styles.clearBtn} onPress={clearText}>
              <Icon name="remove" color={theme['c-primary-dark-100-alpha-500']} size={11} />
            </TouchableOpacity>
          </View>
        ) : null}
        {/* </Animated.View>
      </View> */}
      </View>
    )
  }
)
