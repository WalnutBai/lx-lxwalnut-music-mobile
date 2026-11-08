declare namespace LX {
  namespace List {
    interface UserListInfo {
      id: string
      name: string
      // list: LX.Music.MusicInfo[]
      source?: LX.OnlineSource
      sourceListId?: string
      // position?: number
      locationUpdateTime: number | null
      origin?: 'created' | 'collected'
    }

    /**
     * 本地收藏歌单（与「自建歌单」分开的子类型）。
     *
     * 它的特殊性（来自 `core/syncSourceList.ts`）：
     * **它是一个在线歌单的镜像快照** —— `source` + `sourceListId` 指回原歌单，
     * 因此可以用 `syncSourceList()` 重新拉取原歌单并 `overwriteListMusics` 覆盖本地歌曲。
     * 自建歌单没有这两个字段，因此**不可能**回源同步。
     *
     * `sourceListId` 形式不固定（由 `getSourceListIdentity()` 解析）：
     * - wy/tx：`wy__123` / `https://y.qq.com/n/ryqq/playlist/123`
     * - kg：`global_collection_id=xxx`
     * - 榜单：`board__<bangid>`（走 `core/leaderboard` 取数）
     */
    interface CollectedListInfo extends UserListInfo {
      origin: 'collected'
      source: LX.OnlineSource
      sourceListId: string
    }

    interface MyDefaultListInfo {
      id: 'default'
      name: '试听列表'
      // list: LX.Music.MusicInfo[]
    }

    interface MyLoveListInfo {
      id: 'love'
      name: '我的收藏'
      // list: LX.Music.MusicInfo[]
    }

    interface MyTempListInfo {
      id: 'temp'
      name: '播放列表'
      // list: LX.Music.MusicInfo[]
      // TODO: save default lists info
      meta: {
        id?: string
      }
    }

    type MyListInfo = MyDefaultListInfo | MyLoveListInfo | UserListInfo

    interface MyAllList {
      defaultList: MyDefaultListInfo
      loveList: MyLoveListInfo
      userList: UserListInfo[]
      tempList: MyTempListInfo
    }

    type SearchHistoryList = string[]
    type ListPositionInfo = Record<string, number>
    type ListUpdateInfo = Record<
      string,
      {
        updateTime: number
        isAutoUpdate: boolean
      }
    >

    type ListSaveType = 'myList' | 'downloadList'
    type ListSaveInfo =
      | {
          type: 'myList'
          data: Partial<MyAllList>
        }
      | {
          type: 'downloadList'
          data: LX.Download.ListItem[]
        }

    type ListActionDataOverwrite = MakeOptional<LX.List.ListDataFull, 'tempList'>
    interface ListActionAdd {
      position: number
      listInfos: UserListInfo[]
    }
    type ListActionRemove = string[]
    type ListActionUpdate = UserListInfo[]
    interface ListActionUpdatePosition {
      ids: string[]
      position: number
    }

    interface ListActionMusicAdd {
      id: string
      musicInfos: LX.Music.MusicInfo[]
      addMusicLocationType: LX.AddMusicLocationType
    }

    interface ListActionMusicMove {
      fromId: string
      toId: string
      musicInfos: LX.Music.MusicInfo[]
      addMusicLocationType: LX.AddMusicLocationType
    }

    interface ListActionCheckMusicExistList {
      listId: string
      musicInfoId: string
    }

    interface ListActionMusicRemove {
      listId: string
      ids: string[]
    }

    type ListActionMusicUpdate = Array<{
      id: string
      musicInfo: LX.Music.MusicInfo
    }>

    interface ListActionMusicUpdatePosition {
      listId: string
      position: number
      ids: string[]
    }

    interface ListActionMusicOverwrite {
      listId: string
      musicInfos: LX.Music.MusicInfo[]
    }

    type ListActionMusicClear = string[]

    interface MyDefaultListInfoFull extends MyDefaultListInfo {
      list: LX.Music.MusicInfo[]
    }
    interface MyLoveListInfoFull extends MyLoveListInfo {
      list: LX.Music.MusicInfo[]
    }
    interface UserListInfoFull extends UserListInfo {
      list: LX.Music.MusicInfo[]
    }
    interface MyTempListInfoFull extends MyTempListInfo {
      list: LX.Music.MusicInfo[]
    }

    interface ListDataFull {
      defaultList: LX.Music.MusicInfo[]
      loveList: LX.Music.MusicInfo[]
      userList: UserListInfoFull[]
      tempList: LX.Music.MusicInfo[]
    }

    type ListMusics = LX.Music.MusicInfo[]
  }
}
