import { memo, useRef } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import Badge from '@/components/common/Badge'
import { QUALITY_BADGE_TYPE, getQualityBadgeText } from '@/utils/qualityBadge'
import { Icon } from '@/components/common/Icon'
import PlayingIcon from '@/components/common/PlayingIcon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { scaleSizeH, setSpText } from '@/utils/pixelRatio'
import { formatDuration } from '../utils'
import { useLocalCover } from './useLocalCover'
import type { LocalSong } from '../types'

export const ITEM_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

const FORMAT_COLORS: Record<string, string> = {
  FLAC: '#E8B000',
  MP3: '#3B82F6',
  WAV: '#00BFA5',
  M4A: '#EC4899',
  AAC: '#A855F7',
  OGG: '#F97316',
  OPUS: '#EF4444',
  APE: '#22C55E',
  WMA: '#B45309',
  MP4: '#64748B',
}
const FORMAT_COLOR_FALLBACK = '#94A3B8'

export default memo(
  ({
    song,
    active = false,
    showAlbum = false,
    manage = false,
    checked = false,
    showIndex = false,
    index = 0,
    onPress,
    onLongPress,
    onToggleSelect,
    onShowMenu,
    width = '100%',
    pageScale = 1,
    rowHeight,
  }: {
    song: LocalSong
    active?: boolean
    showAlbum?: boolean
    manage?: boolean
    checked?: boolean
    showIndex?: boolean
    index?: number
    onPress: () => void
    onLongPress?: () => void
    onToggleSelect?: () => void
    onShowMenu?: (position: { x: number; y: number; w: number; h: number }) => void
    width?: '50%' | '100%'
    pageScale?: number
    rowHeight?: number
  }) => {
    const theme = useTheme()
    const t = useI18n()
    const moreButtonRef = useRef<TouchableOpacity>(null)
    const k = pageScale
    const dim = (v: number) => (k > 1 ? Math.round(v * k) : v)
    const ft = (size: number) => (k > 1 ? setSpText(size) * k : undefined)
    const { pic: coverUri, refresh: refreshCover } = useLocalCover(song.path, song.picUrl)
    const audioFormat = (() => {
      const m = /\.([a-zA-Z0-9]+)$/.exec(song.path || '')
      return m ? m[1].toUpperCase() : ''
    })()
    const formatColor = FORMAT_COLORS[audioFormat] || FORMAT_COLOR_FALLBACK
    const qualityBadgeType = song.quality ? QUALITY_BADGE_TYPE[song.quality] : undefined
    const subText = showAlbum
      ? `${song.singer || t('local_music_unknown_artist')} - ${song.album || t('local_music_unknown_album')}`
      : song.singer || t('local_music_unknown_artist')

    const handleShowMenu = () => {
      if (moreButtonRef.current?.measure) {
        moreButtonRef.current.measure((fx, fy, width, height, px, py) => {
          onShowMenu?.({
            x: Math.ceil(px),
            y: Math.ceil(py),
            w: Math.ceil(width),
            h: Math.ceil(height),
          })
        })
      }
    }

    return (
      <View
        style={{
          ...styles.row,
          width,
          height: rowHeight ?? ITEM_HEIGHT,
          backgroundColor:
            active || checked ? theme['c-primary-background-hover'] : 'rgba(0,0,0,0)',
          borderLeftWidth: checked ? 3 : 0,
          borderLeftColor: checked ? theme['c-primary-font'] : 'transparent',
        }}
      >
        <TouchableOpacity
          style={styles.left}
          onPress={onPress}
          onLongPress={onLongPress}
          delayLongPress={350}
        >
          <View
            style={
              showIndex ? { ...styles.snIndex, width: dim(40) } : { ...styles.sn, width: dim(70) }
            }
          >
            {showIndex ? (
              active ? (
                <PlayingIcon />
              ) : (
                <Text
                  color={theme['c-font']}
                  size={k > 1 ? undefined : 12}
                  style={ft(12) ? { fontSize: ft(12) } : undefined}
                >
                  {index + 1}
                </Text>
              )
            ) : (
              <Image
                url={coverUri}
                style={{ ...styles.cover, width: dim(52), height: dim(52), borderRadius: dim(4) }}
                cache={false}
                onError={refreshCover}
              />
            )}
          </View>
          <View style={styles.info}>
            <Text
              color={active ? theme['c-primary-font'] : theme['c-font']}
              numberOfLines={1}
              style={ft(15) ? { fontSize: ft(15) } : undefined}
            >
              {song.name || t('local_music_unknown_album')}
            </Text>
            <View style={styles.subWrap}>
              {audioFormat ? (
                <Text
                  style={[
                    styles.formatTag,
                    { backgroundColor: formatColor },
                    ft(9) ? { fontSize: ft(9), lineHeight: Math.round(11 * k) } : undefined,
                  ]}
                  size={k > 1 ? undefined : 9}
                  color="#ffffff"
                  numberOfLines={1}
                >
                  {audioFormat}
                </Text>
              ) : null}
              {qualityBadgeType ? (
                <Badge type={qualityBadgeType}>{getQualityBadgeText(song.quality, t)}</Badge>
              ) : null}
              <Text
                style={[styles.subText, ft(11) ? { fontSize: ft(11) } : undefined]}
                size={k > 1 ? undefined : 11}
                color={active ? theme['c-primary-alpha-200'] : theme['c-500']}
                numberOfLines={1}
              >
                {subText}
              </Text>
            </View>
          </View>
        </TouchableOpacity>
        <Text
          size={k > 1 ? undefined : 11}
          color={theme['c-font-label']}
          style={[styles.duration, ft(11) ? { fontSize: ft(11) } : undefined]}
        >
          {formatDuration(song.duration)}
        </Text>
        {manage ? (
          <TouchableOpacity
            onPress={onToggleSelect}
            style={[styles.moreButton, { justifyContent: 'center', alignItems: 'center' }]}
          >
            <Icon
              name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
              style={{ color: theme['c-primary-font'] }}
              size={18}
            />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={handleShowMenu} ref={moreButtonRef} style={styles.moreButton}>
            <Icon name="dots-vertical" style={{ color: theme['c-font-label'] }} size={12} />
          </TouchableOpacity>
        )}
      </View>
    )
  }
)

const styles = StyleSheet.create({
  row: {
    height: ITEM_HEIGHT,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    paddingRight: 2,
  },
  left: {
    flex: 1,
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  sn: {
    width: 70,
    justifyContent: 'center',
    alignItems: 'center',
    paddingLeft: 5,
    paddingRight: 5,
  },
  snIndex: {
    width: 40,
    justifyContent: 'center',
    alignItems: 'center',
    paddingLeft: 5,
    paddingRight: 5,
  },
  cover: {
    width: 52,
    height: 52,
    borderRadius: 4,
  },
  info: {
    flexGrow: 1,
    flexShrink: 1,
    paddingRight: 2,
  },
  subWrap: {
    paddingTop: 3,
    flexDirection: 'row',
    alignItems: 'center',
  },
  formatTag: {
    borderRadius: 3,
    paddingHorizontal: 3,
    paddingTop: 0,
    paddingBottom: 1,
    marginRight: 4,
    alignSelf: 'flex-start',
    lineHeight: 11,
    overflow: 'hidden',
  },
  subText: {
    flexGrow: 0,
    flexShrink: 1,
    fontWeight: '300',
  },
  duration: {
    marginRight: 2,
  },
  moreButton: {
    height: '80%',
    paddingLeft: 10,
    paddingRight: 16,
    justifyContent: 'center',
  },
})
