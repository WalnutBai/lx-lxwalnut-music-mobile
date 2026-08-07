// 单曲行 —— 完全复刻「我的列表」MusicList/ListItem：
// 封面模式：左侧 sn(宽70) 渲染封面（无封面时 Image 组件内置「无封面」占位图标）
// 序号模式：左侧 snIndex(宽40，远小于封面) 渲染数字序号（播放中行显示 PlayingIcon）
// 中歌名+歌手副标题 / 右时长+三点更多
import { memo, useRef } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import PlayingIcon from '@/components/common/PlayingIcon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { scaleSizeH } from '@/utils/pixelRatio'
import { formatDuration } from '../utils'
import { useLocalCover } from './useLocalCover'
import type { LocalSong } from '../types'

export const ITEM_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

/** 音频格式标签配色：FLAC 黄、MP3 蓝，其余按色系区分；未匹配格式用灰色 */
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

/** 真实音质档位徽章：短标签 + 配色（Mother→Atmos+→Hi-Res→Flac→320K→128K，首字母大写英文） */
const QUALITY_BADGE: Partial<Record<LX.Quality, { label: string; color: string }>> = {
  master: { label: 'Master', color: '#C084FC' },
  atmos: { label: 'Atmos', color: '#F43F5E' },
  atmos_plus: { label: 'Atmos+', color: '#FB7185' },
  hires: { label: 'Hi-Res', color: '#38BDF8' },
  flac: { label: 'Flac', color: '#E8B000' },
  '320k': { label: '320K', color: '#64748B' },
  '128k': { label: '128K', color: '#94A3B8' },
}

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
  }: {
    song: LocalSong
    /** 当前播放中（高亮） */
    active?: boolean
    /** 副标题显示「歌手 - 专辑」（详情页用） */
    showAlbum?: boolean
    /** 列表管理模式（勾选） */
    manage?: boolean
    checked?: boolean
    /** 序号模式：左侧仅显示数字序号（区域远小于封面），播放中显示播放图标 */
    showIndex?: boolean
    /** 序号（从 0 开始，显示为 index + 1） */
    index?: number
    onPress: () => void
    onLongPress?: () => void
    onToggleSelect?: () => void
    /** 更多按钮点击（传入按钮锚定坐标用于弹出菜单） */
    onShowMenu?: (position: { x: number; y: number; w: number; h: number }) => void
  }) => {
    const theme = useTheme()
    const t = useI18n()
    const moreButtonRef = useRef<TouchableOpacity>(null)
    // 封面读取策略与播放器一致：优先存储 picUrl，为空或加载失败实时 readPic 抽取
    const { pic: coverUri, refresh: refreshCover } = useLocalCover(song.path, song.picUrl)
    // 音频格式：从文件路径提取扩展名（wav → WAV），无扩展名返回空串不显示标签
    const audioFormat = (() => {
      const m = /\.([a-zA-Z0-9]+)$/.exec(song.path || '')
      return m ? m[1].toUpperCase() : ''
    })()
    const formatColor = FORMAT_COLORS[audioFormat] || FORMAT_COLOR_FALLBACK
    const qualityBadge = song.quality ? QUALITY_BADGE[song.quality] : undefined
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
          backgroundColor: active || checked ? theme['c-primary-background-hover'] : 'rgba(0,0,0,0)',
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
          <View style={showIndex ? styles.snIndex : styles.sn}>
            {showIndex ? (
              active ? (
                <PlayingIcon />
              ) : (
                <Text color={theme['c-font']} size={12}>
                  {index + 1}
                </Text>
              )
            ) : (
              // 封面模式：无封面时 Image 组件内置「无封面」默认占位图标
              <Image url={coverUri} style={styles.cover} cache={false} onError={refreshCover} />
            )}
          </View>
          <View style={styles.info}>
            <Text color={active ? theme['c-primary-font'] : theme['c-font']} numberOfLines={1}>
              {song.name || t('local_music_unknown_album')}
            </Text>
            <View style={styles.subWrap}>
              {/* 音频格式标签（如 WAV/FLAC），显示在歌手名前面；实底色块 + 白字 */}
              {audioFormat ? (
                <Text
                  style={[styles.formatTag, { backgroundColor: formatColor }]}
                  size={9}
                  color="#ffffff"
                  numberOfLines={1}
                >
                  {audioFormat}
                </Text>
              ) : null}
              {qualityBadge ? (
                <Text
                  style={[styles.qualityTag, { borderColor: qualityBadge.color, color: qualityBadge.color }]}
                  size={9}
                  numberOfLines={1}
                >
                  {qualityBadge.label}
                </Text>
              ) : null}
              <Text
                style={styles.subText}
                size={11}
                color={active ? theme['c-primary-alpha-200'] : theme['c-500']}
                numberOfLines={1}
              >
                {subText}
              </Text>
            </View>
          </View>
        </TouchableOpacity>
        <Text size={11} color={theme['c-font-label']} style={styles.duration}>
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
            <Icon name="dots-vertical" style={{ color: theme['c-350'] }} size={12} />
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
  qualityTag: {
    borderRadius: 3,
    borderWidth: 1,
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
