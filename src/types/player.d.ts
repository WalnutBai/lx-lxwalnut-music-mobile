import type { Track as RNTrack } from 'react-native-track-player'

declare global {
  namespace LX {
    namespace Player {
      interface MusicInfo {
        id: string | null
        pic: string | null | undefined
        lrc: string | null
        tlrc: string | null
        rlrc: string | null
        lxlrc: string | null
        rawlrc: string | null
        // url: string | null
        name: string
        alias?: string
        singer: string
        album: string
        artists?: Array<{ id: string | number; mid?: string; name: string }>
      }

      interface LyricInfo extends LX.Music.LyricInfo {
        rawlrcInfo: LX.Music.LyricInfo
      }

      type PlayMusic = LX.Music.MusicInfo | LX.Download.ListItem

      type PlayMusicInfo = Readonly<{
        musicInfo: PlayMusic
        listId: string
        isTempPlay: boolean
      }>

      interface PlayInfo {
        playIndex: number
        playerListId: string | null
        playerPlayIndex: number
      }

      interface TempPlayListItem {
        listId: string | null
        musicInfo: PlayMusic
        isTop?: boolean
      }

      interface SavedPlayInfo {
        time: number
        maxTime: number
        listId: string
        index: number
        tempMeta?: LX.List.MyTempListInfo['meta'] | null
        /** Playlist the song was picked from (single play), kept for long-press locating. */
        sourceListId?: string | null
        /** Id of the song `sourceListId` belongs to, so a stale source is never restored. */
        musicId?: string | null
      }

      type PlayHistorySource = 'Search' | 'Rec' | 'Detail' | 'List'

      interface PlayHistoryItem {
        id: string
        musicInfo: LX.Music.MusicInfo
        playedAt: number
        playTime: number
        maxTime: number
        listId: string | null
        source: PlayHistorySource
      }

      type PlayMode = 'online' | 'local' | 'web' | 'xiaoai'

      interface PlayStatsItem {
        id: string
        musicId: string
        source: LX.Source
        mode?: LX.Player.PlayMode
        playedAt: number
        playTime: number
        maxTime: number
        quality: LX.Quality | null
        name: string
        singer: string
        album: string
        fingerprint: string
        musicInfo: LX.Music.MusicInfo | null
      }

      interface Track extends RNTrack {
        musicId: string
        // original: PlayMusic
        // quality: LX.Quality
      }
    }
  }
}
