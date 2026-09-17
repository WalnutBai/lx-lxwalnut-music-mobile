import { memo, useEffect, useMemo, useRef } from 'react'
import { Animated, View, TouchableOpacity } from 'react-native'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { scaleSizeH } from '@/utils/pixelRatio'
import useBottomInset from '@/hooks/useBottomInset'
import { usePlayerBarHeight } from '@/context/PlayerBarHeightContext'
import { useSettingValue } from '@/store/setting/hook'

export type SelectMode = 'single' | 'range'

interface Props {
  visible: boolean
  selectMode: SelectMode
  isSelectAll: boolean
  onSwitchMode: (mode: SelectMode) => void
  onSelectAll: (isAll: boolean) => void
  onExitSelectMode: () => void
  onDownload: () => void
}

const BAR_HEIGHT = scaleSizeH(44)
/** 播放栏未测量时的兜底高度（dp），测量完成后立即被真实值替换 */
const FALLBACK_PLAYER_BAR_HEIGHT = 55

export default memo(({
  visible,
  selectMode,
  isSelectAll,
  onSwitchMode,
  onSelectAll,
  onExitSelectMode,
  onDownload,
}: Props) => {
  const theme = useTheme()
  const t = useI18n()
  const bottomInset = useBottomInset()
  const playerBarHeight = usePlayerBarHeight()
  const bottomPlayerBgOpacity = useSettingValue('theme.bottomPlayerBgOpacity')
  const bottomPlayerBgRadius = useSettingValue('theme.bottomPlayerBgRadius')
  const animFade = useRef(new Animated.Value(0)).current
  const animTranslateY = useRef(new Animated.Value(20)).current
  const isVisibleRef = useRef(false)

  useEffect(() => {
    if (visible && !isVisibleRef.current) {
      isVisibleRef.current = true
      animTranslateY.setValue(20)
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
      ]).start()
    } else if (!visible && isVisibleRef.current) {
      isVisibleRef.current = false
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
      ]).start()
    }
  }, [visible, animFade, animTranslateY])

  /**
   * 跟随底层播放器卡片的透明度和圆角。
   * ⚠️ 必须放在下面「未可见时 return null」**之前**：hook 不能出现在提前 return 之后，
   * 否则 visible 由 false 变 true 时本次渲染会多出一个 hook →
   * `Rendered more hooks than during the previous render` 直接崩掉整页
   * （表现：点控制卡「批量操作」/ 长按歌曲行进入多选时页面报错）。
   * 2026-09-17 定位。
   */
  const cardBg = useMemo(() => {
    const contentBg = (theme['c-content-background'] as string) || 'rgb(255, 255, 255)'
    const m = contentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    const rgb = m ? `${m[1]}, ${m[2]}, ${m[3]}` : '255, 255, 255'
    return `rgba(${rgb}, ${bottomPlayerBgOpacity / 100})`
  }, [theme, bottomPlayerBgOpacity])

  if (!visible && !isVisibleRef.current) return null

  // 动态计算 bottom：安全区 + 播放栏真实高度 + 间距
  const effectivePlayerBarHeight = playerBarHeight > 0 ? playerBarHeight : FALLBACK_PLAYER_BAR_HEIGHT
  const bottomPos = bottomInset + effectivePlayerBarHeight + 16

  return (
    <Animated.View
      style={[
        styles.container,
        {
          bottom: bottomPos,
          borderRadius: bottomPlayerBgRadius ?? 14,
          opacity: animFade,
          transform: [{ translateY: animTranslateY }],
          backgroundColor: cardBg,
        },
      ]}
      pointerEvents={visible ? 'auto' : 'none'}
    >
      <View style={styles.switchBtn}>
        <Button
          onPress={() => onSwitchMode('single')}
          style={[
            styles.btn,
            {
              backgroundColor:
                selectMode === 'single' ? theme['c-button-background'] : 'rgba(0,0,0,0)',
            },
          ]}
        >
          <Text size={13} color={theme['c-button-font']}>{t('list_select_single')}</Text>
        </Button>
        <Button
          onPress={() => onSwitchMode('range')}
          style={[
            styles.btn,
            {
              backgroundColor:
                selectMode === 'range' ? theme['c-button-background'] : 'rgba(0,0,0,0)',
            },
          ]}
        >
          <Text size={13} color={theme['c-button-font']}>{t('list_select_range')}</Text>
        </Button>
      </View>
      <TouchableOpacity onPress={onDownload} style={styles.btn}>
        <Text size={13} color={theme['c-button-font']}>{t('download')}</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => onSelectAll(!isSelectAll)} style={styles.btn}>
        <Text size={13} color={theme['c-button-font']}>
          {t(isSelectAll ? 'list_select_unall' : 'list_select_all')}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={onExitSelectMode} style={styles.btn}>
        <Text size={13} color={theme['c-button-font']}>{t('list_select_cancel')}</Text>
      </TouchableOpacity>
    </Animated.View>
  )
})

const styles = createStyle({
  container: {
    position: 'absolute',
    left: 10,
    right: 10,
    height: BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    paddingHorizontal: 4,
    shadowColor: 'rgba(0, 0, 0, 0.2)',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 51,
    zIndex: 51,
    overflow: 'hidden',
  },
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
