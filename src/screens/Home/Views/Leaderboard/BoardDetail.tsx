import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import SonglistDetail from '@/screens/SonglistDetail'
import type { PlaylistLoader } from '@/screens/SonglistDetail/MusicList'
import type { ListDetailInfo, ListInfoItem } from '@/store/songlist/state'
import { getListDetail, getListDetailAll } from '@/core/leaderboard'
import { SOURCE_BRAND_COLORS } from '@/config/constant'
import { useI18n } from '@/lang'

export interface BoardDetailProps {
  source: LX.OnlineSource
  id: string
  name: string
  cover?: string
  onBack: () => void
  onFirstSongCover?: (source: LX.OnlineSource, bangid: string, pic: string) => void
}

const SOURCE_TAG_SOURCES: string[] = Object.keys(SOURCE_BRAND_COLORS)

export default memo(
  ({ source, id, name, cover, onBack, onFirstSongCover }: BoardDetailProps) => {
    const t = useI18n()
    const platformName = SOURCE_TAG_SOURCES.includes(source) ? t(`source_real_${source}`) : ''

    const info = useMemo<ListInfoItem>(
      () => ({ id, source, name, author: platformName, img: cover, desc: '' }),
      [id, source, name, platformName, cover]
    )

    const loader = useMemo<PlaylistLoader>(
      () => ({
        getPage: async (page, isRefresh = false) => {
          const res = await getListDetail(id, page, isRefresh)
          const pic = res.list[0]?.meta?.picUrl ?? ''
          const bangid = id.split('__')[1] ?? ''
          if (pic && bangid && onFirstSongCover) onFirstSongCover(source, bangid, pic)
          return { ...res, source, info: { name, img: cover, desc: '', author: platformName } } as unknown as ListDetailInfo
        },
        getAll: () => getListDetailAll(id),
      }),
      [id, source, name, cover, platformName, onFirstSongCover]
    )

    return (
      <View style={StyleSheet.absoluteFill}>
        <SonglistDetail info={info} onBack={onBack} initialScrollToInfo={null} loader={loader} />
      </View>
    )
  }
)
