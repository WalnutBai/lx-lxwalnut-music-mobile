import { createClient, FileStat } from 'webdav'
import { Buffer } from 'buffer'
import RNFetchBlob from 'rn-fetch-blob'
import settingState from '@/store/setting/state'
import { webDAVLog } from '@/core/webdavMusic/logger'

let client: any = null

function getClient() {
  if (client) return client

  const settings = settingState.setting
  const url = settings['sync.webdav.url']
  const username = settings['sync.webdav.username']
  const password = settings['sync.webdav.password']

  if (!url || !username) {
    webDAVLog.warn('client_init_failed stage=get_client reason=invalid_param')
    return null
  }

  client = createClient(url, { username, password })
  return client
}

/**
 * When WebDAV configuration changes, call this function to reset the client instance.
 */
export function resetClient() {
  client = null
}

export async function testConnection(): Promise<boolean> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  await cli.getDirectoryContents('/')
  return true
}

const retryLocked = async <T>(operation: () => Promise<T>, path: string): Promise<T> => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation()
    } catch (error: unknown) {
      const status =
        error && typeof error === 'object' && 'status' in error ? error.status : undefined
      if (status !== 423 || attempt >= 5) throw error
      const delay = 1500 * (attempt + 1)
      webDAVLog.warn(`request_locked url=${path} attempt=${attempt + 1} maxAttempts=5 delay=${delay} reason=conflict action=retry_after`)
      await new Promise<void>((resolve) => setTimeout(resolve, delay))
    }
  }
}

/**
 * Create directories step by step, compatible with servers that do not support recursive creation.
 * @param cli WebDAV client instance
 * @param dirPath directory path to create
 */
async function ensureDirectoryExists(cli: any, dirPath: string): Promise<void> {
  if (!dirPath || dirPath === '/') return

  const segments = dirPath.split('/').filter(Boolean)
  let currentPath = ''

  for (const segment of segments) {
    currentPath += `/${segment}`
    try {
      if (!(await retryLocked(() => cli.exists(currentPath), currentPath))) {
        await retryLocked(() => cli.createDirectory(currentPath), currentPath)
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`创建目录 ${currentPath} 失败: ${message}`)
    }
  }
}

/**
 * Upload file, automatically create parent directories if they do not exist.
 * @param path full file path, e.g., /LX_Music/playlists.json
 * @param content file content
 */
export async function uploadFile(path: string, content: string): Promise<void> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')

  const dirPath = path.substring(0, path.lastIndexOf('/'))

  await ensureDirectoryExists(cli, dirPath)

  await retryLocked(() => cli.putFileContents(path, content, { overwrite: true }), path)
}

export async function uploadBinaryFile(path: string, content: Uint8Array): Promise<void> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  await ensureDirectoryExists(cli, path.substring(0, path.lastIndexOf('/')))
  await retryLocked(
    () => cli.putFileContents(path, Buffer.from(content), { overwrite: true }),
    path
  )
}

/**
 * Download file, return null if file does not exist.
 * @param path full file path
 */
export async function downloadFile(path: string): Promise<string | null> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  try {
    return await retryLocked(() => cli.getFileContents(path, { format: 'text' }), path)
  } catch (error: any) {
    if (error.status === 404 || error.status === 409) {
      return null
    }
    webDAVLog.error(`downloadFile: Unexpected error for "${path}":`, error)
    throw error
  }
}

export async function downloadBinaryFile(path: string): Promise<string | null> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  try {
    const content = await retryLocked(() => cli.getFileContents(path, { format: 'binary' }), path)
    if (typeof content === 'string') return Buffer.from(content, 'binary').toString('base64')
    if (content instanceof ArrayBuffer) return Buffer.from(content).toString('base64')
    return Buffer.from(content).toString('base64')
  } catch (error: unknown) {
    const status =
      error && typeof error === 'object' && 'status' in error ? error.status : undefined
    if (status === 404 || status === 409) return null
    throw error
  }
}

/**
 * Get file status, return null if file does not exist.
 * @param path full file path
 */
/**
 * Check if a music info object is a WebDAV music.
 */
export function isWebDAVMusicInfo(musicInfo: LX.Music.MusicInfo | null | undefined): boolean {
  if (!musicInfo?.meta) return false
  return 'webdav' in musicInfo.meta && (musicInfo.meta as any).webdav === true
}

export async function getStat(path: string): Promise<FileStat | null> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  try {
    return (await cli.stat(path)) as Promise<FileStat>
  } catch (error: any) {
    if (error.status === 404 || error.status === 409) {
      return null
    }
    webDAVLog.error(`getStat: Unexpected error for "${path}":`, error)
    throw error
  }
}

export function isWebDavConfigured(): boolean {
  const settings = settingState.setting
  return !!(settings['sync.webdav.url'] && settings['sync.webdav.username'])
}

export async function uploadWebDavFile({
  localPath,
  fileName,
  onProgress,
}: {
  localPath: string
  fileName: string
  onProgress?: (uploaded: number, total: number) => void
}): Promise<{ remotePath: string }> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')

  const settings = settingState.setting
  const baseUrl = (settings['sync.webdav.url'] || '').replace(/\/+$/, '')
  const username = settings['sync.webdav.username'] || ''
  const password = settings['sync.webdav.password'] || ''

  const basePath = (settings['sync.webdav.uploadPath'] || '/LX_Music/').replace(/\/+$/, '')
  const remotePath = `${basePath}/${fileName}`
  const dirPath = remotePath.substring(0, remotePath.lastIndexOf('/'))

  await ensureDirectoryExists(cli, dirPath)

  const stat = await RNFetchBlob.fs.stat(localPath)
  const total = parseInt(stat.size, 10)

  const fullUrl = `${baseUrl}${remotePath}`
  const auth = Buffer.from(`${username}:${password}`).toString('base64')

  await RNFetchBlob.fetch(
    'PUT',
    fullUrl,
    {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/octet-stream',
    },
    RNFetchBlob.wrap(localPath)
  )

  onProgress?.(total, total)

  return { remotePath }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / 1048576).toFixed(1)}MB`
}

export async function listDirectories(path: string): Promise<string[]> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  const contents = await cli.getDirectoryContents(path)
  const items: any[] = Array.isArray(contents) ? contents : ((contents as any)?.data ?? [])
  return items
    .filter((item: any) => item.type === 'directory')
    .map((item: any) => item.basename as string)
    .sort((a: string, b: string) => a.localeCompare(b))
}

export async function createDirectory(path: string): Promise<void> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  await cli.createDirectory(path)
}

export async function deleteDirectory(path: string): Promise<void> {
  const cli = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  if (!path || path === '/') throw new Error('不能删除根目录')
  await cli.deleteFile(path)
}
