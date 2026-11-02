import { memo, useEffect } from 'react'
import RecSongs from './RecSongs'
import { setPlaylistTitle } from '@/core/common'

export default memo(
  ({
    initialScrollToInfo = null,
  }: {
    initialScrollToInfo?: LX.Music.MusicInfoOnline | null
  }) => {
    useEffect(() => {
      setPlaylistTitle('每日推荐')
      return () => setPlaylistTitle(null)
    }, [])
    return <RecSongs type="recommend" initialScrollToInfo={initialScrollToInfo} />
  }
)
