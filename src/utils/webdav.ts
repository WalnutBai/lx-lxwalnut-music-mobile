import { createClient, FileStat } from 'webdav'
import type { Response, WebDAVClient } from 'webdav'
import { Buffer } from 'buffer'
import RNFetchBlob from 'rn-fetch-blob'
import settingState from '@/store/setting/state'
import { webDAVLog, webDAVSyncLog } from '@/core/webdavMusic/logger'

type WebDAVConnection = { url: string; username: string; password: string }

let client: any = null
let clientConfig: WebDAVConnection | null = null

function getClient() {
  const settings = settingState.setting
  const url = settings['sync.webdav.url']
  const username = settings['sync.webdav.username']
  const password = settings['sync.webdav.password']

  if (!url || !username) {
    resetClient()
    webDAVLog.warn('client_init_failed stage=get_client reason=invalid_param')
    return null
  }

  if (clientConfig?.url === url && clientConfig.username === username && clientConfig.password === password) {
    return client
  }
  client = createClient(url, { username, password })
  clientConfig = { url, username, password }
  return client
}

/**
 * When WebDAV configuration changes, call this function to reset the client instance.
 */
export function resetClient() {
  client = null
  clientConfig = null
}

export async function testConnection(config: WebDAVConnection & { path: string }, signal?: AbortSignal): Promise<boolean> {
  const { url, username, password } = config
  if (!url || !username) throw new Error('WebDAV 未配置')
  const cli = createClient(url, { username, password })
  const folder = (config.path || '/LX_Music/').trim().split('/').filter(Boolean).join('/')
  const directory = '/' + folder
  const list = () => withSharedRetry(requestSignal => cli.getDirectoryContents(directory, { signal: requestSignal }), signal)
  try {
    await list()
  } catch (error) {
    if (requestStatus(error) !== 404) throw error
    await ensureDirectoryExists(cli, directory, true, signal)
    await list()
  }

  const token = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  const probe = (folder ? directory : '') + '/.lx-webdav-test-' + token + '.txt'
  const read = async (requestSignal: AbortSignal) => {
    const response = await cli.customRequest(probe, { method: 'GET', headers: { 'Cache-Control': 'no-cache' }, signal: requestSignal })
    if (response.status !== 200) throw sharedHttpError(response.status)
    return response.text()
  }
  let created = false
  let uncertain = false
  try {
    await withSharedRetry(async requestSignal => {
      try {
        const response = await cli.customRequest(probe, {
          method: 'PUT', headers: { 'If-None-Match': '*', 'Content-Type': 'text/plain' },
          data: token, signal: requestSignal,
        })
        if (![200, 201, 204].includes(response.status)) throw sharedHttpError(response.status)
        created = true
      } catch (error) {
        if (isTemporarySharedFailure(error)) uncertain = true
        throw error
      }
    }, signal)
    if (await withSharedRetry(read, signal) !== token) throw new Error('WebDAV 测试文件内容不一致')
  } finally {
    // A cancelled/lost PUT can still have reached the server. Clean up only the
    // owned probe, with a fresh bounded request rather than the cancelled signal.
    if (!created && uncertain) {
      try {
        created = await withSharedDeadline(read) === token
      } catch { /* No proof that the probe exists or belongs to this test. */ }
    }
    if (created) {
      let attempted = false
      await withSharedRetry(async requestSignal => {
        // Let cleanup finish after cancellation, but do not retry it.
        if (attempted && signal?.aborted) throw new Error('WebDAV 请求已取消')
        attempted = true
        try {
          await cli.deleteFile(probe, { signal: requestSignal })
        } catch (error) {
          if (requestStatus(error) !== 404) throw error
        }
      })
    }
  }
  if (signal?.aborted) throw new Error('WebDAV 请求已取消')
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
      webDAVLog.warn(
        `request_locked url=${path} attempt=${attempt + 1} maxAttempts=5 delay=${delay} reason=conflict action=retry_after`
      )
      await new Promise<void>((resolve) => setTimeout(resolve, delay))
    }
  }
}

/**
 * Create directories step by step, compatible with servers that do not support recursive creation.
 * @param cli WebDAV client instance
 * @param dirPath directory path to create
 */
async function ensureDirectoryExists(cli: any, dirPath: string, shared = false, signal?: AbortSignal): Promise<void> {
  if (!dirPath || dirPath === '/') return

  const segments = dirPath.split('/').filter(Boolean)
  let currentPath = ''

  for (const segment of segments) {
    currentPath += `/${segment}`
    try {
      const execute = <T>(operation: (signal?: AbortSignal) => Promise<T>) => shared
        ? withSharedRetry(requestSignal => operation(requestSignal), signal)
        : retryLocked(() => operation(), currentPath)
      if (!(await execute(signal => cli.exists(currentPath, signal ? { signal } : undefined)))) {
        await execute(signal => cli.createDirectory(currentPath, signal ? { signal } : undefined))
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`创建目录 ${currentPath} 失败: ${message}`)
    }
  }
}

export interface SharedFilePresent {
  readonly kind: 'present'
  readonly body: string
  readonly etag?: string
  readonly lastModified?: string
}

export type SharedFileRead = SharedFilePresent | { readonly kind: 'missing' }
export type SharedFileWrite =
  | { kind: 'written'; current: SharedFilePresent }
  | { kind: 'precondition_failed' }
  | { kind: 'missing_validator' }

const sharedVersions = new WeakMap<SharedFileRead, { cli: WebDAVClient; path: string }>()

const registerSharedVersion = <T extends SharedFileRead>(cli: WebDAVClient, path: string, version: T): T => {
  sharedVersions.set(version, { cli, path })
  return version
}

const sharedHttpError = (status: number) => Object.assign(new Error(`WebDAV HTTP ${status}`), { status })

const requestStatus = (error: unknown) =>
  error && typeof error === 'object' && 'status' in error ? error.status : undefined

const validator = (response: Response, name: string): string | undefined => {
  const value = response.headers.get(name)
  const trimmed = value?.trim()
  return trimmed && (name !== 'etag' || trimmed !== '*') ? value ?? undefined : undefined
}

const withSharedDeadline = async <T>(run: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal, timeoutMs = 15_000): Promise<T> => {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (parent?.aborted) throw new Error('WebDAV 请求已取消')
  parent?.addEventListener('abort', cancel)
  const deadline = setTimeout(cancel, timeoutMs)
  try {
    const result = await run(controller.signal)
    if (parent?.aborted) throw new Error('WebDAV 请求已取消')
    return result
  } finally {
    clearTimeout(deadline)
    parent?.removeEventListener('abort', cancel)
  }
}

const isTemporarySharedFailure = (error: unknown) => {
  const status = requestStatus(error)
  return status === undefined || status === 408 || status === 423 || status === 429 ||
    (typeof status === 'number' && status >= 500 && status < 600)
}

const withSharedRetry = async <T>(run: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal, timeoutMs?: number): Promise<T> => {
  try {
    return await withSharedDeadline(run, signal, timeoutMs)
  } catch (error) {
    if (signal?.aborted || !isTemporarySharedFailure(error)) throw error
    webDAVSyncLog.warn(`event=transport_retry status=retry http_status=${requestStatus(error) ?? 'unknown'}`)
    return withSharedDeadline(run, signal, timeoutMs)
  }
}

export async function readSharedFile(
  path: string,
  { cached, refresh, retry = true }: { cached?: SharedFilePresent; refresh?: boolean; retry?: boolean } = {}
): Promise<SharedFileRead> {
  const cli: WebDAVClient | null = getClient()
  if (!cli) throw new Error('WebDAV 未配置')

  const cachedScope = cached ? sharedVersions.get(cached) : undefined
  const previous = !refresh && cachedScope?.cli === cli && cachedScope.path === path ? cached : undefined
  const headers: Record<string, string> = { 'Cache-Control': 'no-cache' }
  if (previous?.etag) headers['If-None-Match'] = previous.etag
  else if (previous?.lastModified) headers['If-Modified-Since'] = previous.lastModified

  const readTimeout = path.endsWith('.zip') ? 60_000 : undefined
  const runWithDeadline = <T,>(run: (signal: AbortSignal) => Promise<T>): Promise<T> =>
    retry ? withSharedRetry(run, undefined, readTimeout) : withSharedDeadline(run, undefined, readTimeout)
  return runWithDeadline(async (signal) => {
    if (getClient() !== cli) throw sharedHttpError(409)
    let response: Response
    try {
      response = await cli.customRequest(path, { method: 'GET', headers, signal })
    } catch (error: unknown) {
      if (requestStatus(error) === 404) return registerSharedVersion(cli, path, { kind: 'missing' })
      throw error
    }

    if (response.status === 404) return registerSharedVersion(cli, path, { kind: 'missing' })
    if (response.status === 304 && previous && (previous.etag || previous.lastModified)) {
      return registerSharedVersion(cli, path, {
        ...previous,
        etag: validator(response, 'etag') ?? previous.etag,
        lastModified: validator(response, 'last-modified') ?? previous.lastModified,
      })
    }
    if (response.status !== 200) throw sharedHttpError(response.status)
    return registerSharedVersion(cli, path, {
      kind: 'present',
      body: path.endsWith('.zip') ? Buffer.from(await response.arrayBuffer()).toString('base64') : await response.text(),
      etag: validator(response, 'etag'),
      lastModified: validator(response, 'last-modified'),
    })
  })
}

export async function writeSharedFile(
  path: string, body: string, current: SharedFileRead,
  isCurrent: () => boolean | Promise<boolean> = () => true,
  allowUnconditional = false, parentReady = false,
): Promise<SharedFileWrite> {
  const cli: WebDAVClient | null = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  const sameTarget = () => getClient() === cli
  const scope = sharedVersions.get(current)
  if (scope?.cli !== cli || scope.path !== path) throw new Error('shared_target_changed')

  const send = async (version: SharedFileRead): Promise<SharedFileWrite> => {
    const headers: Record<string, string> = {
      'Cache-Control': 'no-cache',
      'Content-Type': path.endsWith('.zip') ? 'application/zip' : 'application/json; charset=utf-8',
    }
    if (version.kind === 'missing') headers['If-None-Match'] = '*'
    else if (version.etag && !/^W\//i.test(version.etag)) headers['If-Match'] = version.etag
    else if (version.lastModified) headers['If-Unmodified-Since'] = version.lastModified
    else if (!allowUnconditional) return { kind: 'missing_validator' }
    if (!await isCurrent() || !sameTarget()) return { kind: 'precondition_failed' }
    sharedVersions.delete(version)
    const uploadTimeout = Math.min(180_000, 30_000 + Math.ceil(body.length * 0.75 / 50))
    return withSharedDeadline(async signal => {
      let response: Response
      try {
        response = await cli.customRequest(path, { method: 'PUT', headers, data: path.endsWith('.zip') ? Buffer.from(body, 'base64') : body, signal })
      } catch (error) {
        if (requestStatus(error) === 412) return { kind: 'precondition_failed' }
        throw error
      }
      if (response.status === 412) return { kind: 'precondition_failed' }
      if (![200, 201, 204].includes(response.status)) throw sharedHttpError(response.status)
      return { kind: 'written', current: registerSharedVersion(cli, path, {
        kind: 'present', body, etag: validator(response, 'etag'), lastModified: validator(response, 'last-modified'),
      }) }
    }, undefined, uploadTimeout)
  }

  if (current.kind === 'missing' && !parentReady) await ensureDirectoryExists(cli, path.substring(0, path.lastIndexOf('/')), true)
  if (!sameTarget() || !sharedVersions.has(current)) throw new Error('shared_target_changed')
  try {
    return await send(current)
  } catch (error) {
    if (!isTemporarySharedFailure(error) || !sameTarget()) throw error
    webDAVSyncLog.warn(`event=cloud_write status=uncertain http_status=${requestStatus(error) ?? 'unknown'} action=readback`)
    const observed = await readSharedFile(path, { refresh: true, retry: false })
    if (!sameTarget()) throw error
    if (observed.kind === 'present' && observed.body === body) return { kind: 'written', current: observed }
    const unchanged = current.kind === 'missing' ? observed.kind === 'missing'
      : observed.kind === 'present' && observed.body === current.body &&
        observed.etag === current.etag && observed.lastModified === current.lastModified
    if (!unchanged) throw error
    // The first write may still complete. Any uncertain second outcome keeps the caller's receipt.
    webDAVSyncLog.warn('event=cloud_write status=retry action=conditional_put')
    const result = await send(observed)
    if (result.kind === 'written') return result
    throw error
  }
}

// An absent directory is distinct from a failed listing.
export async function listSharedFiles(path: string): Promise<string[] | null> {
  const cli: WebDAVClient | null = getClient()
  if (!cli) throw new Error('WebDAV 未配置')
  try {
    const result = await withSharedRetry(signal => cli.getDirectoryContents(path, { signal }))
    if (getClient() !== cli) throw sharedHttpError(409)
    if (!Array.isArray(result)) throw new Error('无效的 WebDAV 目录')
    return result.filter(item => item.type === 'file').map(item => item.basename)
  } catch (error) {
    if (requestStatus(error) === 404 && getClient() === cli) return null
    throw error
  }
}

export async function ensureSharedDirectory(path: string, isCurrent: () => boolean) {
  const cli = getClient()
  if (!cli || !isCurrent()) throw sharedHttpError(409)
  await ensureDirectoryExists(cli, path, true)
  if (getClient() !== cli || !isCurrent()) throw sharedHttpError(409)
}

export async function deleteExpiredStatsFile(path: string, isCurrent: () => boolean) {
  const cli = getClient()
  if (!cli || !isCurrent() || !/\/play-stats\/\d{4}-(0[1-9]|1[0-2])\.json$/.test(path)) throw sharedHttpError(409)
  try {
    await withSharedRetry(signal => {
      if (getClient() !== cli || !isCurrent()) throw sharedHttpError(409)
      return cli.deleteFile(path, { signal })
    })
  } catch (error) {
    if (requestStatus(error) !== 404) throw error
  }
}

/**
 * Check if a music info object is a WebDAV music.
 */
export function isWebDAVMusicInfo(musicInfo: LX.Music.MusicInfo | null | undefined): boolean {
  if (!musicInfo?.meta) return false
  return 'webdav' in musicInfo.meta && (musicInfo.meta as any).webdav === true
}

async function getStat(path: string): Promise<FileStat | null> {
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
