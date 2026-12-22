import { memo, useRef } from 'react'
import { View, TouchableOpacity, StyleSheet } from 'react-native'
import Text from '@/components/common/Text'
import Badge, { type BadgeType } from '@/components/common/Badge'
import { Icon } from '@/components/common/Icon'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useFontSize } from '@/store/common/hook'
import { getPageScale, scaleSizeH, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { createStyle, type RowInfo } from '@/utils/tools'
import Image from '@/components/common/Image'
import { useLocalCover } from '@/screens/Home/Views/LocalMusic/components/useLocalCover'
import PlayingIcon from '@/components/common/PlayingIcon'
import { useIsWyLiked, useIsTxLiked, useIsKgLiked } from '@/store/user/hook'
import SelectionCheck from '@/components/Selection/SelectionCheck'
import { handleLikeMusic, handleTxLikeMusic, handleKgLikeMusic } from './listAction'

export const ITEM_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

const createScaledStyles = (k: number) =>
  StyleSheet.create({
    listItem: {
      flexDirection: 'row',
      flexWrap: 'nowrap',
      paddingRight: Math.round(2 * k),
      alignItems: 'center',
    },
    listItemLeft: {
      flex: 1,
      flexGrow: 1,
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
    },
    checkWrap: {
      paddingLeft: Math.round(12 * k),
      paddingRight: Math.round(2 * k),
      justifyContent: 'center',
      alignItems: 'center',
    },
    sn: {
      width: Math.round(70 * k),
      justifyContent: 'center',
      alignItems: 'center',
      paddingLeft: Math.round(5 * k),
      paddingRight: Math.round(5 * k),
    },
    snIndex: {
      width: Math.round(40 * k),
      justifyContent: 'center',
      alignItems: 'center',
      paddingLeft: Math.round(5 * k),
      paddingRight: Math.round(5 * k),
    },
    snNumber: {
      width: Math.round(30 * k),
      justifyContent: 'center',
      alignItems: 'center',
    },
    albumArt: {
      width: Math.round(52 * k),
      height: Math.round(52 * k),
      borderRadius: Math.round(4 * k),
    },
    itemInfo: {
      flexGrow: 1,
      flexShrink: 1,
      paddingLeft: Math.round(2 * k),
      paddingRight: Math.round(2 * k),
    },
    listItemSingle: {
      paddingTop: Math.round(2 * k),
      flexDirection: 'row',
      alignItems: 'center',
    },
    listItemSingleText: {
      flexGrow: 0,
      flexShrink: 1,
      fontWeight: '300',
    },
    likeButton: {
      height: '80%',
      paddingHorizontal: Math.round(8 * k),
      justifyContent: 'center',
      alignItems: 'center',
    },
    moreButton: {
      height: '80%',
      paddingLeft: Math.round(10 * k),
      paddingRight: Math.round(16 * k),
      justifyContent: 'center',
    },
  })

const LocalMusicCover = ({
  path,
  picUrl,
  style,
}: {
  path?: string
  picUrl?: string
  style: any
}) => {
  const { pic, refresh } = useLocalCover(path, picUrl || undefined)
  return <Image url={pic} style={style} cache={false} onError={refresh} />
}

const useQualityTag = (musicInfo: LX.Music.MusicInfoOnline) => {
  const t = useI18n()
  let info: { type: BadgeType | null; text: string } = { type: null, text: '' }
  const qualitys = (musicInfo.meta as LX.Music.MusicInfoMeta_online)?._qualitys ?? {}
  if (qualitys.master) {
    info.type = 'secondary'
    info.text = t('quality_lossless_master')
  } else if (qualitys.atmos_plus) {
    info.type = 'secondary'
    info.text = t('quality_lossless_atmos_plus')
  } else if (qualitys.atmos) {
    info.type = 'secondary'
    info.text = t('quality_lossless_atmos')
  } else if (qualitys.hires) {
    info.type = 'secondary'
    info.text = t('quality_lossless_24bit')
  } else if (qualitys.flac) {
    info.type = 'sq'
    info.text = t('quality_lossless')
  } else if (qualitys['320k']) {
    info.type = 'hq'
    info.text = t('quality_high_quality')
  }

  return info
}

export default memo(
  ({
    item,
    index,
    showSource,
    onPress,
    onLongPress,
    onShowMenu,
    selectionMode = false,
    selected = false,
    rowInfo,
    playingId,
    listId,
    onLike,
    likedInFavorites = false,
    showCover = true,
    hideMenu = false,
    hideLike = false,
    showIndex = false,
    height,
  }: {
    item: LX.Music.MusicInfoOnline
    index: number
    showSource?: boolean
    onPress: (item: LX.Music.MusicInfoOnline, index: number) => void
    onLongPress: (item: LX.Music.MusicInfoOnline, index: number) => void
    onShowMenu: (
      item: LX.Music.MusicInfoOnline,
      index: number,
      position: { x: number; y: number; w: number; h: number }
    ) => void
    selectionMode?: boolean
    selected?: boolean
    rowInfo: RowInfo
    playingId?: string | null
    listId?: string
    onLike?: (item: LX.Music.MusicInfoOnline) => void
    likedInFavorites?: boolean
    showCover?: boolean
    hideMenu?: boolean
    hideLike?: boolean
    showIndex?: boolean
    height?: number
  }) => {
    const theme = useTheme()
    const { width: windowW } = useWindowSize()
    const appFontSize = useFontSize()
    const k = getPageScale(windowW)
    const ft = (size: number) => (k > 1 ? setSpText(size) * k : undefined)
    const rowStyles = k > 1 ? createScaledStyles(k) : styles
    const rowHeight =
      height ?? (k > 1 ? Math.round(LIST_ITEM_HEIGHT * k * appFontSize) : ITEM_HEIGHT)
    const meta = (item.meta ?? {}) as Partial<LX.Music.MusicInfoMeta_online> & Record<string, any>
    const bilibiliPageCount = meta._bilibiliData?.pageCount as number | undefined
    const isPlaying = playingId === item.id
    const isSelected = selected
    const isWyLiked = useIsWyLiked(meta.songId ?? item.id)
    const isTxLiked = useIsTxLiked(item, item.source === 'tx' && likedInFavorites)
    const isKgLiked = useIsKgLiked(meta.hash || meta.songId || item.id)

    const moreButtonRef = useRef<TouchableOpacity>(null)
    const handleShowMenu = () => {
      if (moreButtonRef.current?.measure) {
        moreButtonRef.current.measure((fx, fy, width, height, px, py) => {
          onShowMenu(item, index, {
            x: Math.ceil(px),
            y: Math.ceil(py),
            w: Math.ceil(width),
            h: Math.ceil(height),
          })
        })
      }
    }

    const showLikeButton = item.source === 'wy' || item.source === 'tx' || item.source === 'kg'
    const isLiked =
      item.source === 'tx'
        ? isTxLiked
        : likedInFavorites || (item.source === 'wy' ? isWyLiked : item.source === 'kg' && isKgLiked)

    const handleLike = () => {
      if (onLike) return onLike(item)
      if (item.source === 'wy') {
        handleLikeMusic(item)
      } else if (item.source === 'tx') {
        handleTxLikeMusic(item)
      } else if (item.source === 'kg') {
        handleKgLikeMusic(item)
      }
    }

    const tagInfo = useQualityTag(item)
    const historySource = (
      item as LX.Music.MusicInfoOnline & { playHistorySource?: LX.Player.PlayHistorySource }
    ).playHistorySource
    const singer = item.singer

    return (
      <View
        style={{
          ...rowStyles.listItem,
          width: rowInfo.rowWidth,
          height: rowHeight,
          backgroundColor:
            isPlaying || isSelected ? theme['c-primary-background-hover'] : 'rgba(0,0,0,0)',
        }}
      >
        <TouchableOpacity
          style={rowStyles.listItemLeft}
          onPress={() => onPress(item, index)}
          onLongPress={() => onLongPress(item, index)}
        >
          {selectionMode ? (
            <View style={rowStyles.checkWrap}>
              <SelectionCheck selected={isSelected} size={20} />
            </View>
          ) : null}
          {showCover && showIndex ? (
            <View style={rowStyles.snNumber}>
              <Text color={isPlaying ? theme['c-primary-font'] : theme['c-font-label']} size={12}>
                {index + 1}
              </Text>
            </View>
          ) : null}
          <View style={showCover ? rowStyles.sn : rowStyles.snIndex}>
            {showCover ? (
              (item as any).source === 'local' ? (
                <LocalMusicCover
                  path={(meta as any).filePath || (meta as any).songId}
                  picUrl={meta.picUrl || undefined}
                  style={rowStyles.albumArt}
                />
              ) : (
                <Image url={meta.picUrl} style={rowStyles.albumArt} />
              )
            ) : isPlaying ? (
              <PlayingIcon />
            ) : (
              <Text
                color={theme['c-font']}
                size={12}
                style={ft(12) ? { fontSize: ft(12) } : undefined}
              >
                {index + 1}
              </Text>
            )}
          </View>
          <View style={rowStyles.itemInfo}>
            <Text
              numberOfLines={1}
              color={isPlaying ? theme['c-primary-font'] : theme['c-font']}
              style={ft(15) ? { fontSize: ft(15) } : undefined}
            >
              {item.name}
            </Text>
            <View style={rowStyles.listItemSingle}>
              {showSource ? <Badge type="tertiary">{item.source.toUpperCase()}</Badge> : null}
              {tagInfo.type ? <Badge type={tagInfo.type}>{tagInfo.text}</Badge> : null}
              {item.source === 'wy' && meta.originCoverType === 2 ? (
                <Badge type="normal">cover</Badge>
              ) : null}
              {bilibiliPageCount && bilibiliPageCount > 1 ? (
                <Badge type="normal">{`${bilibiliPageCount}P`}</Badge>
              ) : null}
              {historySource ? <Badge type="normal">{historySource}</Badge> : null}
              <Text
                style={[rowStyles.listItemSingleText, ft(11) ? { fontSize: ft(11) } : undefined]}
                size={11}
                color={isPlaying ? theme['c-primary-alpha-200'] : theme['c-font-label']}
                numberOfLines={1}
              >
                {singer}
              </Text>
            </View>
          </View>
          <Text
            size={11}
            color={isPlaying ? theme['c-primary-alpha-200'] : theme['c-font-label']}
            numberOfLines={1}
            style={ft(11) ? { fontSize: ft(11) } : undefined}
          >
            {item.interval}
          </Text>
        </TouchableOpacity>

        {showLikeButton && !hideLike && !selectionMode ? (
          <TouchableOpacity onPress={handleLike} style={rowStyles.likeButton}>
            <Icon
              name={isLiked ? 'love-filled' : 'love'}
              size={16}
              rawSize={k > 1 ? Math.round(16 * k) : undefined}
              color={isLiked ? theme['c-liked'] : theme['c-font-label']}
            />
          </TouchableOpacity>
        ) : null}

        {hideMenu || selectionMode ? null : (
          <TouchableOpacity
            onPress={handleShowMenu}
            ref={moreButtonRef}
            style={rowStyles.moreButton}
          >
            <Icon
              name="dots-vertical"
              style={{ color: theme['c-font-label'] }}
              size={12}
              rawSize={k > 1 ? Math.round(12 * k) : undefined}
            />
          </TouchableOpacity>
        )}
      </View>
    )
  },
  (prevProps, nextProps) => {
    return !!(
      prevProps.item === nextProps.item &&
      prevProps.index === nextProps.index &&
      prevProps.showSource === nextProps.showSource &&
      prevProps.listId === nextProps.listId &&
      prevProps.onLike === nextProps.onLike &&
      prevProps.likedInFavorites === nextProps.likedInFavorites &&
      prevProps.playingId === nextProps.playingId &&
      prevProps.hideMenu === nextProps.hideMenu &&
      prevProps.hideLike === nextProps.hideLike &&
      (prevProps.item as any).playHistorySource === (nextProps.item as any).playHistorySource &&
      prevProps.selected === nextProps.selected &&
      prevProps.selectionMode === nextProps.selectionMode &&
      prevProps.showCover === nextProps.showCover &&
      prevProps.showIndex === nextProps.showIndex &&
      prevProps.height === nextProps.height
    )
  }
)

const styles = createStyle({
  listItem: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    paddingRight: 2,
    alignItems: 'center',
  },
  listItemLeft: {
    flex: 1,
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkWrap: {
    paddingLeft: 12,
    paddingRight: 2,
    justifyContent: 'center',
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
  snNumber: { width: 30, justifyContent: 'center', alignItems: 'center' },
  albumArt: {
    width: 52,
    height: 52,
    borderRadius: 4,
  },
  itemInfo: {
    flexGrow: 1,
    flexShrink: 1,
    paddingLeft: 2,
    paddingRight: 2,
  },
  listItemSingle: {
    paddingTop: 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  listItemSingleText: {
    flexGrow: 0,
    flexShrink: 1,
    fontWeight: '300',
  },
  likeButton: {
    height: '80%',
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  moreButton: {
    height: '80%',
    paddingLeft: 10,
    paddingRight: 16,
    justifyContent: 'center',
  },
})
