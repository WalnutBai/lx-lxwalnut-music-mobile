import { memo, useCallback, useEffect, useMemo } from 'react'
import SonglistDetail from '@/screens/SonglistDetail'
import { pop } from '@/navigation'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { useLocalFavorites } from '@/core/localRec/hooks'
import { removeFavorites } from '@/core/localRec'
import { useLocalLibrary } from '@/screens/Home/Views/LocalMusic/store'
import { toMusicInfo } from '@/screens/Home/Views/LocalMusic/utils'
import { useI18n } from '@/lang'
import { SolidSurfaceProvider } from '@/store/theme/hook'
import type { ListInfoItem } from '@/store/songlist/state'

export default memo(({ componentId }: { componentId: string }) => {
  const t = useI18n()
  const favorites = useLocalFavorites()
  const library = useLocalLibrary()

  useEffect(() => {
    setComponentId(COMPONENT_IDS.LOCAL_FAVORITES_DETAIL, componentId)
  }, [componentId])

  const favoriteSongs = useMemo(() => {
    const favSet = new Set(favorites)
    return (library?.songs ?? []).filter((song) => favSet.has(song.id))
  }, [library, favorites])

  const localMusics = useMemo(
    () => favoriteSongs.map((song) => toMusicInfo(song)) as unknown as LX.Music.MusicInfoOnline[],
    [favoriteSongs]
  )

  const info = useMemo<ListInfoItem>(
    () => ({
      id: 'local_favorites',
      name: t('local_home_fav_title'),
      author: '',
      desc: '',
      source: 'local' as unknown as LX.OnlineSource,
      total: favoriteSongs.length,
      img: favoriteSongs.find((song) => song.picUrl)?.picUrl || '',
      isFavorites: true,
    }),
    [favoriteSongs, t]
  )

  const handleBack = useCallback(() => {
    void pop(componentId)
  }, [componentId])

  return (
    <SolidSurfaceProvider>
      <SonglistDetail
        info={info}
        onBack={handleBack}
        initialScrollToInfo={null}
        useLocalData
        hideCollect
        localMusics={localMusics}
        onRemoveMusic={removeFavorites}
      />
    </SolidSurfaceProvider>
  )
})
