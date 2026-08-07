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
        /**
         * 当前播放歌曲的列表 id
         */
        musicInfo: PlayMusic
        /**
         * 当前播放歌曲的列表 id
         */
        listId: string
        /**
         * 是否属于 “稍后播放”
         */
        isTempPlay: boolean
      }>

      interface PlayInfo {
        /**
         * 当前正在播放歌曲 index
         */
        playIndex: number
        /**
         * 播放器的播放列表 id
         */
        playerListId: string | null
        /**
         * 播放器播放歌曲 index
         */
        playerPlayIndex: number
      }

      interface TempPlayListItem {
        /**
         * 播放列表id
         */
        listId: string | null
        /**
         * 歌曲信息
         */
        musicInfo: PlayMusic
        /**
         * 是否添加到列表顶部
         */
        isTop?: boolean
      }

      interface SavedPlayInfo {
        time: number
        maxTime: number
        listId: string
        index: number
        tempMeta?: LX.List.MyTempListInfo['meta'] | null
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

      /**
       * 听歌统计的独立记录（append-only，不复用 @play_history）
       * - 不做 31 天限制、不做同日去重，因此可以统计"播放次数"
       * - playTime 为实际有效收听秒数（采集器已钳位/去 seek）
       */
      /**
       * 听歌统计的播放模式：
       * - online   在线播放（走播放器进度循环，精确计时）
       * - local    本地播放 / 在线状态下导入的本地歌曲播放（走播放器进度循环，精确计时）
       * - web      Web 播放器（仅 URL，无法精确计时 → 按歌曲时长估算）
       * - xiaoai   小爱协同（仅 URL，无法精确计时 → 按歌曲时长估算）
       */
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
        /** 重扫曲库后 id 变化时的匹配指纹（标题|歌手|专辑 归一化） */
        fingerprint: string
        /** 仅最近的记录保留，老记录落盘时会被剥离为 null */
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
