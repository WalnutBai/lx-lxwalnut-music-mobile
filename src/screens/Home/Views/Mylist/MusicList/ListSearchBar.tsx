import { useState, useRef, useCallback, useMemo, forwardRef, useImperativeHandle } from 'react'
import { View, TouchableOpacity } from 'react-native'
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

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
  const [text, setText] = useState('')

  const handleChangeText = (text: string) => {
    setText(text)
    onSearch(text.trim())
  }

  return (
    <Input
      onChangeText={handleChangeText}
      placeholder="Search for something..."
      value={text}
      style={styles.input}
      clearBtn
      ref={ref}
    />
  )
})

interface ListSearchBarProps {
  onSearch: (keywork: string) => void
  onExitSearch: () => void
}
export interface ListSearchBarType {
  show: () => void
  hide: () => void
}

const DURATION = 200

export default forwardRef<ListSearchBarType, ListSearchBarProps>(
  ({ onSearch, onExitSearch }, ref) => {
    const t = useI18n()
    const [visible, setVisible] = useState(false)
    const [animatePlayed, setAnimatPlayed] = useState(true)
    const fade = useSharedValue(0)
    const translateY = useSharedValue(0)
    const searchInputRef = useRef<SearchInputType>(null)

    const theme = useTheme()

    const finishShow = useCallback(() => {
      setAnimatPlayed(true)
    }, [])

    const finishHide = useCallback(() => {
      setVisible(false)
      setAnimatPlayed(true)
    }, [])

    const handleShow = useCallback(() => {
      setVisible(true)
      setAnimatPlayed(false)
      requestAnimationFrame(() => {
        translateY.value = -20
        fade.value = withTiming(0.92, { duration: DURATION }, (finished) => {
          if (finished) runOnJS(finishShow)()
        })
        translateY.value = withTiming(0, { duration: DURATION })
      })
    }, [fade, translateY, finishShow])

    const handleHide = useCallback(() => {
      setAnimatPlayed(false)
      fade.value = withTiming(0, { duration: DURATION })
      translateY.value = withTiming(-20, { duration: DURATION }, (finished) => {
        if (finished) runOnJS(finishHide)()
      })
    }, [fade, translateY, finishHide])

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

    const animaStyle = useAnimatedStyle(() => ({
      opacity: fade.value,
      transform: [{ translateY: translateY.value }],
    }))

    const component = useMemo(() => {
      return (
        <Animated.View
          style={[
            styles.container,
            { borderBottomColor: theme['c-border-background'] },
            animaStyle,
          ]}
        >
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
    paddingLeft: 15,
    paddingRight: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
