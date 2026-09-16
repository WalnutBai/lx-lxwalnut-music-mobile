import { memo, useEffect } from 'react'
import RecSongs from './RecSongs'
import { setPlaylistTitle } from '@/core/common'

export default memo(
  ({
    initialScrollToInfo = null,
  }: {
    /** 长按播放器定位：列表加载完成后滚到这首歌 */
    initialScrollToInfo?: LX.Music.MusicInfoOnline | null
  }) => {
    useEffect(() => {
      setPlaylistTitle('每日推荐')
      return () => setPlaylistTitle(null)
    }, [])
    return <RecSongs type="recommend" initialScrollToInfo={initialScrollToInfo} />
  }
)
