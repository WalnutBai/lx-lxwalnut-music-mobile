import { memo, useRef } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import type { LocalFolder } from '../types'

export default memo(
  ({
    folder,
    onPress,
    onShowMenu,
  }: {
    folder: LocalFolder
    onPress: () => void
    onShowMenu?: (position: { x: number; y: number; w: number; h: number }) => void
  }) => {
    const theme = useTheme()
    const t = useI18n()
    const moreButtonRef = useRef<TouchableOpacity>(null)

    const handleShowMenu = () => {
      if (!onShowMenu) return
      if (moreButtonRef.current?.measure) {
        moreButtonRef.current.measure((fx, fy, width, height, px, py) => {
          onShowMenu({
            x: Math.ceil(px),
            y: Math.ceil(py),
            w: Math.ceil(width),
            h: Math.ceil(height),
          })
        })
      }
    }

    return (
      <TouchableOpacity
        activeOpacity={0.5}
        style={{ ...styles.row, borderBottomColor: theme['c-border-background'] }}
        onPress={onPress}
      >
        <SvgIcon name="folder" size={18} color={theme['c-primary-font']} style={styles.icon} />
        <View style={styles.info}>
          <Text numberOfLines={1}>{folder.name}</Text>
          <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
            {folder.path}
          </Text>
        </View>
        <Text size={12} color={theme['c-font-label']}>
          {t('local_music_song_count', { count: folder.songCount })}
        </Text>
        {onShowMenu ? (
          <TouchableOpacity
            ref={moreButtonRef}
            style={styles.moreButton}
            onPress={handleShowMenu}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Icon name="dots-vertical" style={{ color: theme['c-font-label'] }} size={16} />
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>
    )
  }
)

const styles = StyleSheet.create({
  row: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
  },
  icon: {
    marginRight: 10,
  },
  info: {
    flex: 1,
  },
  moreButton: {
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
