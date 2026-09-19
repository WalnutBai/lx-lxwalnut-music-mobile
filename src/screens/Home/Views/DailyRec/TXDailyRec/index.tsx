import { memo, useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import RecSongs from './RecSongs'
import RecPlaylists from './RecPlaylists'
import SonglistDetail from '../../../../SonglistDetail'
import { type ListInfoItem } from '@/store/songlist/state'
import { setPlaylistTitle } from '@/core/common'
import { registerOnlinePlaylistBackHandler } from '@/utils/onlinePlaylistBackState'

export type TXDailyRecSection = 'daily' | 'guess' | 'home' | 'radar' | 'songlist' | 'newsong'

export default memo(
  ({
    section = 'daily',
    initialScrollToInfo = null,
  }: {
    section?: TXDailyRecSection
    /** 长按播放器定位：列表加载完成后滚到这首歌 */
    initialScrollToInfo?: LX.Music.MusicInfoOnline | null
  }) => {
    useEffect(() => {
      const titles: Partial<Record<TXDailyRecSection, string>> = {
        daily: '每日推荐',
        guess: '猜你喜欢',
        home: '主页推荐',
        radar: '雷达推荐',
        songlist: '推荐歌单',
        newsong: '推荐新歌',
      }
      setPlaylistTitle(titles[section] ?? null)
      return () => setPlaylistTitle(null)
    }, [section])
    const [selectedPlaylist, setSelectedPlaylist] = useState<ListInfoItem | null>(null)
    const selectedPlaylistRef = useRef(selectedPlaylist)
    selectedPlaylistRef.current = selectedPlaylist

    useEffect(
      () =>
        registerOnlinePlaylistBackHandler('tx-daily-rec-playlist-detail', 100, () => {
          if (!selectedPlaylistRef.current) return false
          setSelectedPlaylist(null)
          return true
        }),
      []
    )

    const content =
      section === 'songlist' ? (
        <RecPlaylists onOpenDetail={setSelectedPlaylist} />
      ) : (
        /*
          ⚠️ `onOpenDetail` 只有在 `section === 'home'` 时才需要传：
          `RecSongs` 里 `type === 'home'` 走的是**歌单列表**分支（getHomeFeed），
          点卡片 → `handlePlaylistPress` → `onOpenDetail?.(info)`。不传就等于点击被静默吞掉
          （`e631ba3` 那次「主页推荐回退基线」误删过这一行，表现为「主页推荐里的歌单打不开」）。
          其余 section 走的是歌曲列表（OnlineList），传了也不会被用到。
        */
        <RecSongs
          type={section}
          onOpenDetail={section === 'home' ? setSelectedPlaylist : undefined}
          initialScrollToInfo={initialScrollToInfo}
        />
      )

    return (
      <View style={styles.container}>
        <View style={selectedPlaylist ? styles.hidden : styles.content}>{content}</View>
        {selectedPlaylist ? (
          <View style={StyleSheet.absoluteFill}>
            <SonglistDetail
              info={selectedPlaylist}
              onBack={() => setSelectedPlaylist(null)}
              initialScrollToInfo={initialScrollToInfo}
            />
          </View>
        ) : null}
      </View>
    )
  }
)

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1 },
  hidden: { flex: 1, opacity: 0 },
})
