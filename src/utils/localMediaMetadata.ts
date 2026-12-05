import { readDir, unlink, extname, privateStorageDirectoryPath, existsFile } from '@/utils/fs'
import {
  readPic as _readPic,
  writeMetadata as _writeMetadata,
  writeAllMetadata as _writeAllMetadata,
  type MusicMetadata,
  type MusicMetadataFull,
  readMetadata,
  writePic,
  readLyric,
  writeLyric,
} from 'react-native-local-media-metadata'

export type { MusicMetadata, MusicMetadataFull }
export { readMetadata, writePic, readLyric, writeLyric }

/**
 * 一次读取 + 一次 commit 写入歌名/歌手/专辑/内嵌歌词/封面。
 * WAV 必须用这个：jaudiotagger 每次 commit 都重写整个 RIFF 结构，
 * 分开写 tag、封面、歌词会互相覆盖，最后只剩最后一次写入的内容。
 */
export const writeAllMetadata = async (
  filePath: string,
  metadata: MusicMetadata,
  picPath: string,
  lyric: string
) => {
  return _writeAllMetadata(filePath, metadata, picPath ?? '', lyric ?? '')
}

/**
 * jaudiotagger 给 WAV 的 createDefaultTag() 只 new 了一个空的 WavTag，里面的
 * id3Tag 仍是 null；原生 writeMetadata(isOverwrite=true) 紧接着 setField，
 * 直接空指针，歌名/歌手/专辑一起写失败。
 *
 * WAV 改走 getTagOrCreateAndSetDefault()：WavTagReader 读文件时会补出默认的
 * ID3 tag，后面写标签、封面、歌词都能正常落盘。
 */
export const writeMetadata = async (
  filePath: string,
  metadata: MusicMetadata,
  isOverwrite = true
) => {
  const ext = filePath.substring(filePath.lastIndexOf('.') + 1).toLowerCase()
  return _writeMetadata(filePath, metadata, ext === 'wav' ? false : isOverwrite)
}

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
