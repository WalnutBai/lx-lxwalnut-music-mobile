import { memo, useRef } from 'react'
import { View, TouchableOpacity, StyleSheet } from 'react-native'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { Icon } from '@/components/common/Icon'
import { createStyle, type RowInfo } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useFontSize } from '@/store/common/hook'
import { useAssertApiSupport } from '@/store/common/hook'
import { getPageScale, scaleSizeH, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import Text from '@/components/common/Text'
import Badge, { type BadgeType } from '@/components/common/Badge'
import Image from '@/components/common/Image'
import PlayingIcon from '@/components/common/PlayingIcon'
import { useI18n } from '@/lang'
import { useIsWyLiked, useIsTxLiked, useIsKgLiked } from '@/store/user/hook'
import {
  handleLikeMusic,
  handleTxLikeMusic,
  handleKgLikeMusic,
} from '@/components/OnlineList/listAction'

export const ITEM_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

// 大屏（k>1）整行等比：所有写死尺寸 = 设计值 × k（与 LocalSongRow / OnlineList/ListItem 同一套公式），
// 行高按 设计高×k×应用字体倍率 计算。k=1（手机）走原 styles，逐像素不变。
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
    albumArt: {
      width: Math.round(52 * k),
      height: Math.round(52 * k),
      borderRadius: Math.round(4 * k),
    },
    itemInfo: {
      flexGrow: 1,
      flexShrink: 1,
      paddingRight: Math.round(2 * k),
    },
    listItemSingle: {
      paddingTop: Math.round(3 * k),
      flexDirection: 'row',
    },
    listItemSingleText: {
      flexGrow: 0,
      flexShrink: 1,
      fontWeight: '300',
    },
    moreButton: {
      height: '80%',
      paddingLeft: Math.round(10 * k),
      paddingRight: Math.round(16 * k),
      justifyContent: 'center',
    },
    likeButton: {
      height: '80%',
      paddingHorizontal: Math.round(8 * k),
      justifyContent: 'center',
      alignItems: 'center',
    },
  })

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
  } else if (qualitys['192k']) {
    info.type = 'hq'
    info.text = '192k'
  }

  return info
}

const LOCAL_QUALITY_BADGE: Partial<Record<LX.Quality, { type: BadgeType; text: string }>> = {
  master: { type: 'secondary', text: '母带' },
  atmos: { type: 'secondary', text: '全景声' },
  atmos_plus: { type: 'secondary', text: '2.0全景声' },
  hires: { type: 'secondary', text: 'Hi-Res' },
  flac: { type: 'sq', text: '无损' },
  '320k': { type: 'hq', text: '320K' },
  '128k': { type: 'hq', text: '128K' },
}

/** 本地歌曲音质徽章：优先用「本地音质检测」写入的 meta.quality（无检测则不显示） */
const useLocalQualityTag = (musicInfo: LX.Music.MusicInfoLocal) => {
  const quality = musicInfo.meta?.quality
  if (!quality) return { type: null as BadgeType | null, text: '' }
  const badge = LOCAL_QUALITY_BADGE[quality]
  if (!badge) return { type: null as BadgeType | null, text: '' }
  return badge
}

export default memo(
  ({
    item,
    index,
    activeIndex,
    onPress,
    onShowMenu,
    onLongPress,
    selectedList,
    rowInfo,
    showCover,
  }: {
    item: LX.Music.MusicInfo
    index: number
    activeIndex: number
    onPress: (item: LX.Music.MusicInfo, index: number) => void
    onLongPress: (item: LX.Music.MusicInfo, index: number) => void
    onShowMenu: (
      item: LX.Music.MusicInfo,
      index: number,
      position: { x: number; y: number; w: number; h: number }
    ) => void
    selectedList: LX.Music.MusicInfo[]
    rowInfo: RowInfo
    showCover: boolean
  }) => {
    const theme = useTheme()
    const { width: windowW } = useWindowSize()
    const appFontSize = useFontSize()
    const k = getPageScale(windowW)
    // 字号：setSpText 同源曲线 × k（手机 k=1 保持原值）；尺寸：设计值 × k
    const ft = (size: number) => (k > 1 ? setSpText(size) * k : undefined)
    const rowStyles = k > 1 ? createScaledStyles(k) : styles
    const rowHeight = k > 1 ? Math.round(LIST_ITEM_HEIGHT * k * appFontSize) : ITEM_HEIGHT
    const isSelected = selectedList.includes(item)
    const isSupported = useAssertApiSupport(item.source)
    const moreButtonRef = useRef<TouchableOpacity>(null)

    const isWyLiked = useIsWyLiked(item.meta.songId)
    const txSongId = (item.meta as any).id
    const isNumericId = txSongId && /^\d+$/.test(String(txSongId))
    const txSongMid = isNumericId
      ? String(txSongId)
      : (item.meta as any).songmid ||
        (item.meta as any).strMediaMid ||
        (typeof item.id === 'string' && item.id.startsWith('tx_') ? item.id.slice(3) : item.id)
    const isTxLiked = useIsTxLiked(txSongMid)
    const isKgLiked = useIsKgLiked((item.meta as any).hash || item.meta.songId)
    const showLikeButton = item.source === 'wy' || item.source === 'tx' || item.source === 'kg'
    const isLiked =
      item.source === 'wy'
        ? isWyLiked
        : item.source === 'tx'
          ? isTxLiked
          : item.source === 'kg'
            ? isKgLiked
            : false

    const handleLike = () => {
      if (item.source === 'wy') {
        handleLikeMusic(item as LX.Music.MusicInfoOnline)
      } else if (item.source === 'tx') {
        handleTxLikeMusic(item as LX.Music.MusicInfoOnline)
      } else if (item.source === 'kg') {
        handleKgLikeMusic(item as LX.Music.MusicInfoOnline)
      }
    }

    const tagInfo =
      item.source === 'local'
        ? useLocalQualityTag(item as LX.Music.MusicInfoLocal)
        : useQualityTag(item as LX.Music.MusicInfoOnline)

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

    const active = activeIndex == index
    const singer = item.singer

    return (
      <View
        style={{
          ...rowStyles.listItem,
          width: rowInfo.rowWidth,
          height: rowHeight,
          backgroundColor: isSelected ? theme['c-primary-background-hover'] : 'rgba(0,0,0,0)',
          opacity: isSupported ? 1 : 0.5,
        }}
      >
        <TouchableOpacity
          style={rowStyles.listItemLeft}
          onPress={() => {
            onPress(item, index)
          }}
          onLongPress={() => {
            onLongPress(item, index)
          }}
        >
          <View style={showCover ? rowStyles.sn : rowStyles.snIndex}>
            {showCover ? (
              <Image url={item.meta.picUrl} style={rowStyles.albumArt} />
            ) : active ? (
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
              color={active ? theme['c-primary-font'] : theme['c-font']}
              numberOfLines={1}
              style={ft(15) ? { fontSize: ft(15) } : undefined}
            >
              {item.name}
            </Text>
            <View style={rowStyles.listItemSingle}>
              <Badge>{item.source.toUpperCase()}</Badge>
              {tagInfo.type ? <Badge type={tagInfo.type}>{tagInfo.text}</Badge> : null}
              {item.source === 'wy' &&
              (item as LX.Music.MusicInfoOnline).meta.originCoverType === 2 ? (
                <Badge type="normal">cover</Badge>
              ) : null}
              <Text
                style={[rowStyles.listItemSingleText, ft(11) ? { fontSize: ft(11) } : undefined]}
                size={11}
                color={active ? theme['c-primary-alpha-200'] : theme['c-500']}
                numberOfLines={1}
              >
                {singer}
              </Text>
            </View>
          </View>
          <Text
            size={11}
            color={active ? theme['c-primary-alpha-400'] : theme['c-500']}
            numberOfLines={1}
            style={ft(11) ? { fontSize: ft(11) } : undefined}
          >
            {item.interval}
          </Text>
        </TouchableOpacity>
        {showLikeButton ? (
          <TouchableOpacity onPress={handleLike} style={rowStyles.likeButton}>
            <Icon
              name={isLiked ? 'love-filled' : 'love'}
              size={16}
              rawSize={k > 1 ? Math.round(16 * k) : undefined}
              color={isLiked ? theme['c-liked'] : theme['c-350']}
            />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={handleShowMenu}
          ref={moreButtonRef}
          style={rowStyles.moreButton}
        >
          <Icon
            name="dots-vertical"
            style={{ color: theme['c-350'] }}
            size={12}
            rawSize={k > 1 ? Math.round(12 * k) : undefined}
          />
        </TouchableOpacity>
      </View>
    )
  },
  (prevProps, nextProps) => {
    return !!(
      prevProps.item === nextProps.item &&
      prevProps.index === nextProps.index &&
      prevProps.activeIndex != nextProps.index &&
      nextProps.activeIndex != nextProps.index &&
      nextProps.selectedList.includes(nextProps.item) ==
        prevProps.selectedList.includes(nextProps.item) &&
      prevProps.showCover === nextProps.showCover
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
  albumArt: {
    width: 52,
    height: 52,
    borderRadius: 4,
  },
  itemInfo: {
    flexGrow: 1,
    flexShrink: 1,
    paddingRight: 2,
  },
  listItemSingle: {
    paddingTop: 3,
    flexDirection: 'row',
  },
  listItemSingleText: {
    flexGrow: 0,
    flexShrink: 1,
    fontWeight: '300',
  },

  moreButton: {
    height: '80%',
    paddingLeft: 10,
    paddingRight: 16,
    justifyContent: 'center',
  },
  likeButton: {
    height: '80%',
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
