import { base64ToUint8, createZipBytes, parseZip, uint8ToBase64 } from '@/theme/themes/zipUtils'

export const WEBDAV_BACKUP_FILES = {
  playlists: 'playlists.json',
  settings: 'settings.json',
  userApis: 'user_apis.json',
  playStats: 'play-stats.json',
  downloadTasks: 'download-tasks.json',
  themes: 'themes.zip',
  images: 'images.zip',
  accounts: 'accounts.json',
} as const

export const WEBDAV_BACKUP_FILE_ALIASES: Partial<Record<string, string>> = {
  [WEBDAV_BACKUP_FILES.playlists]: 'lists.json',
  [WEBDAV_BACKUP_FILES.accounts]: 'web-accounts.json',
}

type BackupData = LX.ConfigFile.AllDataV3['data']
export type BackupPart = {
  lastModified: number
  data: BackupData
}
export interface BackupFile {
  name: string
  content: string | Uint8Array
  binary: boolean
}

const legacyJson = (lastModified: number, data: unknown) =>
  JSON.stringify({ version: '2', lastModified, data })

const partJson = (lastModified: number, data: BackupData) =>
  JSON.stringify({ version: '3', lastModified, data })

const createThemesZip = (data: BackupData, lastModified: number): Uint8Array => {
  const files: Array<{ name: string; data: string | Uint8Array }> = [
    { name: 'themes.json', data: partJson(lastModified, { themesData: data.themesData }) },
  ]
  for (const file of data.privateFiles ?? []) {
    if (file.path.startsWith('fonts/'))
      files.push({ name: file.path, data: base64ToUint8(file.data) })
  }
  // 直接产字节：以前 createZip 返回 base64 再 base64ToUint8 转回来，几 MB 数据白过两轮逐字节循环
  return createZipBytes(files)
}

const createImagesZip = (data: BackupData, lastModified: number): Uint8Array => {
  const files: Array<{ name: string; data: string | Uint8Array }> = [
    { name: 'manifest.json', data: partJson(lastModified, {}) },
  ]
  for (const file of data.privateFiles ?? []) {
    if (file.path.startsWith('theme_images/') || file.path.startsWith('backgrounds/')) {
      files.push({ name: file.path, data: base64ToUint8(file.data) })
    }
  }
  return createZipBytes(files)
}

/** 让出 JS 线程一个宏任务：大文件（zip / 全量 JSON）逐个打包之间调用，避免连续重活把 UI 冻住到同步结束 */
const yieldToUI = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/**
 * 逐个产出备份文件（async generator）。
 *
 * ⚠️ 以前是一次性同步构建全部文件（含 themes.zip / images.zip 的纯 JS 打包）再循环上传 ——
 * 打包期间 JS 线程完全冻结，界面无法交互直到整个同步结束。现在改成逐文件产出，
 * 每个文件之间让出一帧，消费端还能穿插网络上传的天然空档。
 */
export async function* createWebDAVBackupFiles(
  data: BackupData,
  selection: LX.ConfigFile.BackupSelection,
  lastModified: number
): AsyncGenerator<BackupFile> {
  if (selection.lists) {
    yield {
      name: WEBDAV_BACKUP_FILES.playlists,
      content: JSON.stringify({
        version: '2',
        lastModified,
        data: data.lists,
        playHistory: selection.playStats ? data.playHistory : undefined,
        playStats: selection.playStats ? data.playStats : undefined,
        downloadTasks: selection.downloadTasks ? data.downloadTasks : undefined,
      }),
      binary: false,
    }
    await yieldToUI()
  }
  if (selection.settings) {
    yield {
      name: WEBDAV_BACKUP_FILES.settings,
      content: legacyJson(lastModified, data.settings),
      binary: false,
    }
    await yieldToUI()
    yield {
      name: WEBDAV_BACKUP_FILES.userApis,
      content: legacyJson(lastModified, data.userApis),
      binary: false,
    }
    await yieldToUI()
  }
  if (selection.playStats) {
    yield {
      name: WEBDAV_BACKUP_FILES.playStats,
      content: partJson(lastModified, { playHistory: data.playHistory, playStats: data.playStats }),
      binary: false,
    }
    await yieldToUI()
  }
  if (selection.downloadTasks) {
    yield {
      name: WEBDAV_BACKUP_FILES.downloadTasks,
      content: partJson(lastModified, { downloadTasks: data.downloadTasks }),
      binary: false,
    }
    await yieldToUI()
  }
  if (selection.themes) {
    yield {
      name: WEBDAV_BACKUP_FILES.themes,
      content: createThemesZip(data, lastModified),
      binary: true,
    }
    await yieldToUI()
  }
  if (selection.images) {
    yield {
      name: WEBDAV_BACKUP_FILES.images,
      content: createImagesZip(data, lastModified),
      binary: true,
    }
    await yieldToUI()
  }
  if (selection.cookies || selection.webAccounts) {
    yield {
      name: WEBDAV_BACKUP_FILES.accounts,
      content: partJson(lastModified, {
        cookies: selection.cookies ? data.cookies : undefined,
        webAccounts: selection.webAccounts ? data.webAccounts : undefined,
      }),
      binary: false,
    }
  }
}

export const getSelectedWebDAVBackupFileNames = (
  selection: LX.ConfigFile.BackupSelection
): string[] => {
  const names: string[] = []
  if (selection.lists) names.push(WEBDAV_BACKUP_FILES.playlists)
  if (selection.settings) {
    names.push(WEBDAV_BACKUP_FILES.settings, WEBDAV_BACKUP_FILES.userApis)
  }
  if (selection.playStats) names.push(WEBDAV_BACKUP_FILES.playStats)
  if (selection.downloadTasks) names.push(WEBDAV_BACKUP_FILES.downloadTasks)
  if (selection.themes) names.push(WEBDAV_BACKUP_FILES.themes)
  if (selection.images) names.push(WEBDAV_BACKUP_FILES.images)
  if (selection.cookies || selection.webAccounts) names.push(WEBDAV_BACKUP_FILES.accounts)
  return names
}

const parseEnvelope = (content: string): { lastModified: number; data: unknown } => {
  const value: unknown = JSON.parse(content)
  if (!value || typeof value !== 'object' || !('data' in value)) throw new Error('备份文件格式无效')
  const lastModified =
    'lastModified' in value && typeof value.lastModified === 'number' ? value.lastModified : 0
  return { lastModified, data: value.data }
}

export const parseWebDAVJsonFile = (name: string, content: string): BackupPart => {
  const envelope = parseEnvelope(content)
  const legacyName = Object.entries(WEBDAV_BACKUP_FILE_ALIASES).find(
    ([, alias]) => alias === name
  )?.[0]
  const canonicalName = legacyName ?? name
  switch (canonicalName) {
    case WEBDAV_BACKUP_FILES.playlists: {
      const value = JSON.parse(content) as Record<string, unknown>
      const wrapped =
        envelope.data && typeof envelope.data === 'object' && 'lists' in envelope.data
          ? (envelope.data as BackupData)
          : null
      return {
        lastModified: envelope.lastModified,
        data: wrapped ?? {
          lists: envelope.data as LX.List.ListDataFull,
          playHistory: Array.isArray(value.playHistory)
            ? (value.playHistory as LX.Player.PlayHistoryItem[])
            : undefined,
          playStats: Array.isArray(value.playStats)
            ? (value.playStats as LX.Player.PlayStatsItem[])
            : undefined,
          downloadTasks: Array.isArray(value.downloadTasks)
            ? (value.downloadTasks as LX.Download.DownloadTask[])
            : undefined,
        },
      }
    }
    case WEBDAV_BACKUP_FILES.settings:
      return {
        lastModified: envelope.lastModified,
        data:
          envelope.data && typeof envelope.data === 'object' && 'settings' in envelope.data
            ? (envelope.data as BackupData)
            : { settings: envelope.data as Partial<LX.AppSetting> },
      }
    case WEBDAV_BACKUP_FILES.userApis:
      return {
        lastModified: envelope.lastModified,
        data: { userApis: envelope.data as NonNullable<BackupData['userApis']> },
      }
    default:
      if (!envelope.data || typeof envelope.data !== 'object') throw new Error(`${name} 格式无效`)
      return { lastModified: envelope.lastModified, data: envelope.data as BackupData }
  }
}

export const parseWebDAVZipFile = (name: string, contentBase64: string): BackupPart => {
  const files = parseZip(contentBase64)
  const metadataName = name === WEBDAV_BACKUP_FILES.themes ? 'themes.json' : 'manifest.json'
  const metadata = files.find((file) => file.name === metadataName)
  if (!metadata) throw new Error(`${name} 缺少 ${metadataName}`)
  const part = parseWebDAVJsonFile(name, metadata.dataStr)
  part.data.privateFiles = files
    .filter((file) => file.name !== metadataName)
    .map((file) => ({ path: file.name, data: uint8ToBase64(file.data) }))
  return part
}

export const mergeBackupPart = (target: BackupData, part: BackupPart): BackupData => ({
  ...target,
  ...part.data,
  privateFiles: [...(target.privateFiles ?? []), ...(part.data.privateFiles ?? [])],
})
