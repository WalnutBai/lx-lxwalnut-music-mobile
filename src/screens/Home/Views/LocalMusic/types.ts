export interface LocalSong {
  id: string
  name: string
  singer: string
  album: string
  albumKey: string
  path: string
  folder: string
  duration: number
  size: number
  ctime: number
  picUrl: string
  source: 'scan' | 'mediaStore'
  sampleRate?: number
  bitDepth?: number
  channels?: number
  quality?: LX.Quality
}

export interface LocalFolder {
  path: string
  name: string
  songCount: number
}

export interface LocalAlbum {
  key: string
  name: string
  artist: string
  songCount: number
  picUrl: string
  path?: string
  duration?: number
  ctime?: number
}

export interface LocalArtist {
  name: string
  albumCount: number
  songCount: number
  picUrl: string
  path?: string
  duration?: number
  ctime?: number
}

export interface LocalLibrary {
  version: number
  updatedAt: number
  songs: LocalSong[]
  folders: LocalFolder[]
  albums: LocalAlbum[]
  artists: LocalArtist[]
}

export interface ScanProgress {
  count: number
  currentPath: string
  phase: 'scanning' | 'done' | 'error'
  error?: string
}

export interface ScanResult {
  songs: LocalSong[]
  folders: LocalFolder[]
  albums: LocalAlbum[]
  artists: LocalArtist[]
}

export interface MediaStoreAudio {
  id: string
  path: string
  name: string
  singer: string
  album: string
  albumId: string
  duration: number
  size: number
}
