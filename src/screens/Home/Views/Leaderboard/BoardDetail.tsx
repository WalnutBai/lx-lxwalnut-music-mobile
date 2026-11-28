import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import SonglistDetail from '@/screens/SonglistDetail'
import type { PlaylistLoader } from '@/screens/SonglistDetail/MusicList'
import type { ListDetailInfo, ListInfoItem } from '@/store/songlist/state'
import { getListDetail, getListDetailAll } from '@/core/leaderboard'
import { SOURCE_BRAND_COLORS } from '@/config/constant'
import { useI18n } from '@/lang'

interface BoardDetailProps {
  source: LX.OnlineSource
  id: string
  name: string
  cover?: string
  initialScrollToInfo?: LX.Music.MusicInfoOnline | null
  /**
   * Hide the "collect playlist" affordance.
   * Defaults to **true**: the leaderboard surface (single board and mixed pages) offers no
   * collecting on any of the five platforms; it only shows where `hideCollect={false}` is
   * passed explicitly.
   */
  hideCollect?: boolean
  onBack: () => void
  onFirstSongCover?: (source: LX.OnlineSource, bangid: string, pic: string) => void
}

const SOURCE_TAG_SOURCES: string[] = Object.keys(SOURCE_BRAND_COLORS)

export default memo(
  ({
    source,
    id,
    name,
    cover,
    initialScrollToInfo = null,
    hideCollect = true,
    onBack,
    onFirstSongCover,
  }: BoardDetailProps) => {
    const t = useI18n()
    const platformName = SOURCE_TAG_SOURCES.includes(source) ? t(`source_real_${source}`) : ''

    /*
      `id` is the route key (`${source}__${bangid}`) while the play-list key is
      `${source}__${bangid}` as well, so info.id must stay unprefixed.
    */
    const bangId = id.includes('__') ? id.split('__')[1] : id

    const info = useMemo<ListInfoItem>(
      () => ({ id: bangId, source, name, author: platformName, img: cover, desc: '' }),
      [bangId, source, name, platformName, cover]
    )

    const loader = useMemo<PlaylistLoader>(
      () => ({
        getPage: async (page, isRefresh = false) => {
          const res = await getListDetail(id, page, isRefresh)
          const pic = res.list[0]?.meta?.picUrl ?? ''
          if (pic && bangId && onFirstSongCover) onFirstSongCover(source, bangId, pic)
          return {
            ...res,
            source,
            info: { name, img: cover, desc: '', author: platformName },
          } as unknown as ListDetailInfo
        },
        getAll: () => getListDetailAll(id),
      }),
      [id, source, name, cover, platformName, onFirstSongCover, bangId]
    )

    return (
      <View style={StyleSheet.absoluteFill}>
        <SonglistDetail
          info={info}
          onBack={onBack}
          initialScrollToInfo={initialScrollToInfo}
          hideCollect={hideCollect}
          loader={loader}
          playListContext="leaderboard"
        />
      </View>
    )
  }
)
