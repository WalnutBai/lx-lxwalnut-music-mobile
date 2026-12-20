import { readDir, unlink, extname, privateStorageDirectoryPath, existsFile } from '@/utils/fs'
import { readPic as _readPic } from 'react-native-local-media-metadata'
export {
  type MusicMetadata,
  type MusicMetadataFull,
  readMetadata,
  writeMetadata,
  writeAllMetadata,
  writePic,
  readLyric,
  writeLyric,
} from 'react-native-local-media-metadata'

const picCachePath = privateStorageDirectoryPath + '/local-media-covers'

export const scanAudioFiles = async (dirPath: string) => {
  console.log(`[LOCAL][scan] dir=${dirPath}`)
  const files = await readDir(dirPath)
  console.log(`[LOCAL][scan] files_found=${files.length}`)

  const supportedAudioExts = [
    '.mp3',
    '.m4a',
    '.flac',
    '.wav',
    '.ogg',
    '.aac',
    '.wma',
    '.m4b',
    '.mp4',
    '.opus',
  ]

  const audioFiles = files
    .filter((file) => {
      if (file.mimeType?.startsWith('audio/')) return true
      const fileExt = extname(file?.name ?? '').toLowerCase()
      if (supportedAudioExts.includes(fileExt)) return true
      return false
    })
    .map((file) => file)

  console.log(`[LOCAL][scan] audio_files_after_filter=${audioFiles.length}`)
  if (audioFiles.length > 0) {
    audioFiles.forEach((f, i) => {
      console.log(`[LOCAL][scan] ${i + 1}. ${f.name} - mimeType: ${f.mimeType || 'unknown'}`)
    })
  }

  return audioFiles
}

const encodeFileUri = (path: string): string => {
  if (/^https?:\/\//.test(path)) return path
  const raw = path.startsWith('file://') ? path.slice('file://'.length) : path
  const encoded = raw
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `file://${encoded}`
}

export const readPic = async (filePath: string): Promise<string> => {
  const safePath = encodeFileUri(filePath)
  let rawPath = await _readPic(safePath, picCachePath)

  if (rawPath) {
    const cacheFilePath = rawPath.startsWith('file://') ? rawPath.substring(7) : rawPath
    if (!(await existsFile(cacheFilePath))) {
      try {
        await unlink(cacheFilePath)
      } catch {}
      rawPath = await _readPic(safePath, picCachePath)
    }
  }

  if (rawPath && !rawPath.startsWith('file://') && rawPath.startsWith('/')) {
    rawPath = `file://${rawPath}`
  }
  return rawPath ? encodeFileUri(rawPath) : rawPath
}
