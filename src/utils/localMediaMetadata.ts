import {temporaryDirectoryPath, readDir, unlink, extname, privateStorageDirectoryPath, existsFile} from '@/utils/fs'
import { readPic as _readPic } from 'react-native-local-media-metadata'
export {
  type MusicMetadata,
  type MusicMetadataFull,
  readMetadata,
  writeMetadata,
  writePic,
  readLyric,
  writeLyric,
} from 'react-native-local-media-metadata'

let cleared = false
export const picCachePath = privateStorageDirectoryPath + '/local-media-covers';

export const getPicCachePath = () => picCachePath;

export const scanAudioFiles = async (dirPath: string) => {
  console.log(`[扫描音频] 扫描目录: ${dirPath}`)
  const files = await readDir(dirPath)
  console.log(`[扫描音频] 找到 ${files.length} 个文件`)
  
  const supportedAudioExts = [
    '.mp3', '.m4a', '.flac', '.wav', '.ogg', '.aac', '.wma', '.m4b', '.mp4', '.opus'
  ]
  
  const audioFiles = files
    .filter((file) => {
      if (file.mimeType?.startsWith('audio/')) return true
      const fileExt = extname(file?.name ?? '').toLowerCase()
      if (supportedAudioExts.includes(fileExt)) return true
      return false
    })
    .map((file) => file)
  
  console.log(`[扫描音频] 过滤后音频文件: ${audioFiles.length} 个`)
  if (audioFiles.length > 0) {
    audioFiles.forEach((f, i) => {
      console.log(`[扫描音频]   ${i + 1}. ${f.name} - mimeType: ${f.mimeType || '未知'}`)
    })
  }
  
  return audioFiles
}

const clearPicCache = async () => {
  await unlink(picCachePath)
  cleared = true
}

// 将本地文件路径转成 <Image> / 原生模块可正确解析的 file:// URI。
// 必须对每一路径段做 percent-encode：文件名里的 %、(、)、空格、非 ASCII 字符若不转义，
// 会被 Android（Fresco 显示封面 / 原生模块按 URI 打开文件）当成非法 URI
// → 封面加载失败 / 抽图失败。这与播放器 playList.ts 的 toLocalFileUri 是同一根因、同一修法。
// 在线 http(s) URL 原样返回，不受影响。
const encodeFileUri = (path: string): string => {
  if (/^https?:\/\//.test(path)) return path
  const raw = path.startsWith('file://') ? path.slice('file://'.length) : path
  const encoded = raw.split('/').map((segment) => encodeURIComponent(segment)).join('/')
  return `file://${encoded}`
}

export const readPic = async (filePath: string): Promise<string> => {
  // 原生模块按 URI 解析路径，先转成合法的 file:// URI 再传进去（与播放器 toLocalFileUri 一致），
  // 否则文件名里的 %、(、) 等会被当成非法转义导致抽不出封面。
  const safePath = encodeFileUri(filePath)
  let rawPath = await _readPic(safePath, picCachePath);

  // 原生模块返回的是缓存文件路径（文件名仍保留原始特殊字符），若该缓存已被清理
  // 则会导致 Image 读取 ENOENT。这里检查缓存文件是否真实存在，若不存在则删除残留路径后重新提取一次。
  // 注意：existsFile 必须用「解码后的真实文件路径」，而非转义后的 URI，避免每次都误判为不存在。
  if (rawPath) {
    const cacheFilePath = rawPath.startsWith('file://') ? rawPath.substring(7) : rawPath;
    if (!(await existsFile(cacheFilePath))) {
      try {
        await unlink(cacheFilePath)
      } catch {}
      rawPath = await _readPic(safePath, picCachePath)
    }
  }

  if (rawPath && !rawPath.startsWith('file://') && rawPath.startsWith('/')) {
    rawPath = `file://${rawPath}`;
  }
  // 返回给 <Image> 的路径必须做百分号转义，否则文件名里的特殊字符会导致封面加载失败。
  return rawPath ? encodeFileUri(rawPath) : rawPath;
}
