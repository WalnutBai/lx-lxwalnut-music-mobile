declare namespace LX {
  namespace ConfigFile {
    interface MyListInfoPart {
      type: 'playListPart_v2'
      data: LX.List.MyDefaultListInfoFull | LX.List.MyLoveListInfoFull | LX.List.UserListInfoFull
    }
    interface BackupSelection {
      lists: boolean
      playStats: boolean
      downloadTasks: boolean
      settings: boolean
      userApis: boolean
      themes: boolean
      images: boolean
      cookies: boolean
      webAccounts: boolean
    }
    interface BackupWebAccounts {
      webdav?: {
        url?: string
        username?: string
        password?: string
        path?: string
        uploadPath?: string
      }
      oneDrive?: LX.OneDrive.AuthInfo
      oneDrivePending?: LX.OneDrive.PendingAuth
      oneDriveConfig?: LX.OneDrive.Config
      webdavMusicConfig?: LX.WebDAV.Config
    }

    interface BackupPrivateFile {
      path: string
      data: string
    }
    interface AllDataV3 {
      type: 'allData_v3'
      data: {
        selection?: BackupSelection
        lists?: LX.List.ListDataFull
        playHistory?: LX.Player.PlayHistoryItem[]
        playStats?: LX.Player.PlayStatsItem[]
        downloadTasks?: LX.Download.DownloadTask[]
        settings?: Partial<LX.AppSetting>
        cookies?: Partial<LX.AppSetting>
        webAccounts?: BackupWebAccounts
        userApis?: {
          list: LX.UserApi.UserApiInfo[]
          scripts: Record<string, string>
        }
        appStorage?: Record<string, unknown>
        privateStorageRoot?: string
        privateFiles?: BackupPrivateFile[]
        themesData?: LX.Theme[]
        recognitionSource?: 'wy' | 'kg'
      }
    }
  }
}
