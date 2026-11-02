import { useState, useRef, useCallback, useMemo, forwardRef, useImperativeHandle } from 'react'
import { Animated, View, TouchableOpacity } from 'react-native'

import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import useBottomInset from '@/hooks/useBottomInset'
import { usePlayerBarHeight } from '@/context/PlayerBarHeightContext'
import { useSettingValue } from '@/store/setting/hook'

export type SelectMode = 'single' | 'range'

export const MULTI_SELECT_BAR_HEIGHT = scaleSizeH(40)
const FALLBACK_PLAYER_BAR_HEIGHT = 55

export interface MultipleModeBarProps {
  onSwitchMode: (mode: SelectMode) => void
  onSelectAll: (isAll: boolean) => void
  onExitSelectMode: () => void
  onDownload: () => void
}
export interface MultipleModeBarType {
  show: () => void
  setIsSelectAll: (isAll: boolean) => void
  setSwitchMode: (mode: SelectMode) => void
  exitSelectMode: () => void
}

export default forwardRef<MultipleModeBarType, MultipleModeBarProps>(
  ({ onSelectAll, onSwitchMode, onExitSelectMode, onDownload }, ref) => {
    const [visible, setVisible] = useState(false)
    const [animatePlayed, setAnimatPlayed] = useState(true)
    const animFade = useRef(new Animated.Value(0)).current
    const animTranslateY = useRef(new Animated.Value(0)).current
    const [selectMode, setSelectMode] = useState<SelectMode>('single')
    const [isSelectAll, setIsSelectAll] = useState(false)
    const theme = useTheme()
    const bottomInset = useBottomInset()
    const playerBarHeight = usePlayerBarHeight()
    const bottomPlayerBgOpacity = useSettingValue('theme.bottomPlayerBgOpacity')
    const bottomPlayerBgRadius = useSettingValue('theme.bottomPlayerBgRadius')

    useImperativeHandle(ref, () => ({
      show() {
        handleShow()
      },
      setIsSelectAll(isAll) {
        setIsSelectAll(isAll)
      },
      setSwitchMode(mode: SelectMode) {
        setSelectMode(mode)
      },
      exitSelectMode() {
        handleHide()
      },
    }))

    const handleShow = useCallback(() => {
      setVisible(true)
      setAnimatPlayed(false)
      requestAnimationFrame(() => {
        animTranslateY.setValue(20)

        Animated.parallel([
          Animated.timing(animFade, {
            toValue: 0.92,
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
          toValue: 20,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start((finished) => {
        if (!finished) return
        setVisible(false)
        setAnimatPlayed(true)
      })
    }, [animFade, animTranslateY])

    const effectivePlayerBarHeight =
      playerBarHeight > 0 ? playerBarHeight : FALLBACK_PLAYER_BAR_HEIGHT
    const bottomPos = bottomInset + effectivePlayerBarHeight + 16

    const cardBg = useMemo(() => {
      const contentBg = (theme['c-content-background'] as string) || 'rgb(255, 255, 255)'
      const m = contentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
      const rgb = m ? `${m[1]}, ${m[2]}, ${m[3]}` : '255, 255, 255'
      return `rgba(${rgb}, ${bottomPlayerBgOpacity / 100})`
    }, [theme, bottomPlayerBgOpacity])

    const animaStyle = useMemo(
      () => ({
        position: 'absolute' as const,
        left: 10,
        right: 10,
        bottom: bottomPos,
        height: MULTI_SELECT_BAR_HEIGHT,
        flexDirection: 'row' as const,
        alignItems: 'center' as const,
        borderRadius: bottomPlayerBgRadius ?? 14,
        paddingHorizontal: 4,
        shadowColor: 'rgba(0, 0, 0, 0.2)',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 51,
        zIndex: 51,
        overflow: 'hidden' as const,
        backgroundColor: cardBg,
        opacity: animFade,
        transform: [{ translateY: animTranslateY }],
      }),
      [animFade, animTranslateY, bottomPos, cardBg, bottomPlayerBgRadius]
    )

    const handleSelectAll = useCallback(() => {
      const selectAll = !isSelectAll
      setIsSelectAll(selectAll)
      onSelectAll(selectAll)
    }, [isSelectAll, onSelectAll])

    const component = useMemo(() => {
      return (
        <Animated.View style={animaStyle}>
          <View style={styles.switchBtn}>
            <Button
              onPress={() => {
                onSwitchMode('single')
              }}
              style={{
                ...styles.btn,
                backgroundColor:
                  selectMode == 'single' ? theme['c-button-background'] : 'rgba(0,0,0,0)',
              }}
            >
              <Text size={13} color={theme['c-button-font']}>
                {global.i18n.t('list_select_single')}
              </Text>
            </Button>
            <Button
              onPress={() => {
                onSwitchMode('range')
              }}
              style={{
                ...styles.btn,
                backgroundColor:
                  selectMode == 'range' ? theme['c-button-background'] : 'rgba(0,0,0,0)',
              }}
            >
              <Text size={13} color={theme['c-button-font']}>
                {global.i18n.t('list_select_range')}
              </Text>
            </Button>
          </View>

          <TouchableOpacity onPress={onDownload} style={styles.btn}>
            <Text size={13} color={theme['c-button-font']}>
              {global.i18n.t('download')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={handleSelectAll} style={styles.btn}>
            <Text size={13} color={theme['c-button-font']}>
              {global.i18n.t(isSelectAll ? 'list_select_unall' : 'list_select_all')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onExitSelectMode} style={styles.btn}>
            <Text size={13} color={theme['c-button-font']}>
              {global.i18n.t('list_select_cancel')}
            </Text>
          </TouchableOpacity>
        </Animated.View>
      )
    }, [
      animaStyle,
      selectMode,
      theme,
      handleSelectAll,
      isSelectAll,
      onExitSelectMode,
      onSwitchMode,
      onDownload,
    ])

    return !visible && animatePlayed ? null : component
  }
)

const styles = createStyle({
  switchBtn: {
    flexDirection: 'row',
    flex: 1,
  },
  btn: {
    paddingLeft: 14,
    paddingRight: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
})
