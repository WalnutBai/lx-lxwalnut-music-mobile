import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react'
import { Modal, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { useSurface, useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export type CollectChoice = 'local' | 'platform'

export interface CollectChoiceOptions {
  localLabel: string
  platformLabel: string
  title?: string
}

export interface CollectChoiceSheetType {
  show: (options: CollectChoiceOptions, onPick: (choice: CollectChoice) => void) => void
  hide: () => void
}

/**
 * 收藏方向选择：收藏到本地副本 / 收藏到平台账号。
 *
 * ⚠️ 2026-11-07 用户定义的语义：
 * - 爱心（♡ / ♥）= **是否收藏到平台账号**，收藏到本地副本不会点亮爱心；
 * - 只有支持平台收藏的源（网易 / QQ）才弹这个选择框；
 * - 酷我 / 咪咕 / 酷狗 等不支持的直接走本地副本，不弹。
 */
export default forwardRef<CollectChoiceSheetType, object>((_props, ref) => {
  const theme = useTheme()
  const surface = useSurface()
  const [visible, setVisible] = useState(false)
  const [options, setOptions] = useState<CollectChoiceOptions>({
    localLabel: '收藏到本地副本',
    platformLabel: '收藏到平台',
  })
  const pickRef = useRef<((choice: CollectChoice) => void) | null>(null)

  const hide = useCallback(() => {
    setVisible(false)
    pickRef.current = null
  }, [])

  useImperativeHandle(ref, () => ({
    show(next, onPick) {
      console.log(
        `[COLLECT_SHEET] show local=${next.localLabel ?? '-'} platform=${next.platformLabel ?? '-'}`
      )
      setOptions({
        ...next,
        localLabel: next.localLabel ?? '收藏到本地副本',
        platformLabel: next.platformLabel ?? '收藏到平台',
      })
      pickRef.current = onPick
      setVisible(true)
    },
    hide,
  }))

  const handlePick = (choice: CollectChoice) => {
    console.log(`[COLLECT_SHEET] pick choice=${choice}`)
    const pick = pickRef.current
    setVisible(false)
    pickRef.current = null
    pick?.(choice)
  }

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={hide}
      statusBarTranslucent
    >
      <View style={styles.mask}>
        <TouchableOpacity style={styles.maskFill} activeOpacity={1} onPress={hide} />
        <View style={[styles.card, { backgroundColor: theme['c-surface'] }]}>
          <Text size={16} color={theme['c-font']} style={styles.title}>
            {'将歌单收藏到...'}
          </Text>

          <View style={styles.options}>
            <TouchableOpacity
              activeOpacity={0.75}
              style={[styles.option, { backgroundColor: surface.elevated }]}
              onPress={() => handlePick('local')}
            >
              <Text size={15} color={theme['c-font']}>
                {options.localLabel}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.75}
              style={[styles.option, { backgroundColor: surface.elevated }]}
              onPress={() => handlePick('platform')}
            >
              <Text size={15} color={theme['c-font']}>
                {options.platformLabel}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  )
})

const styles = createStyle({
  mask: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 32,
  },
  maskFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 16,
    overflow: 'hidden',
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 20,
  },
  title: {
    textAlign: 'center',
    marginBottom: 16,
  },
  options: {
    flexDirection: 'row',
    columnGap: 10,
  },
  option: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
