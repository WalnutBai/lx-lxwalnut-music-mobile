import { memo, useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import RecSongs from './RecSongs'
import RecPlaylists from './RecPlaylists'
import SonglistDetail from '../../../../SonglistDetail'
import { type ListInfoItem } from '@/store/songlist/state'
import { setPlaylistTitle } from '@/core/common'

export type TXDailyRecSection = 'daily' | 'guess' | 'home' | 'radar' | 'songlist' | 'newsong'

export default memo(({ section = 'daily' }: { section?: TXDailyRecSection }) => {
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

  useEffect(() => {
    const onBackPress = () => {
      if (!selectedPlaylistRef.current) return false
      setSelectedPlaylist(null)
      return true
    }
    const subscription = require('react-native').BackHandler.addEventListener(
      'hardwareBackPress',
      onBackPress
    )
    return () => subscription.remove()
  }, [])

  const content =
    section === 'songlist' ? (
      <RecPlaylists onOpenDetail={setSelectedPlaylist} />
    ) : (
      <RecSongs
        type={section}
        onOpenDetail={section === 'home' ? setSelectedPlaylist : undefined}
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
            initialScrollToInfo={null}
          />
        </View>
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1 },
  hidden: { flex: 1, opacity: 0 },
})
