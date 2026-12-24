import { base64ToUint8, createZipBytes, parseZip, uint8ToBase64 } from '@/theme/themes/zipUtils'

const WEBDAV_BACKUP_FILES = {
  playlists: 'playlists.json',
  settings: 'settings.json',
  userApis: 'user_apis.json',
  playStats: 'play-stats.json',
  themes: 'themes.zip',
  images: 'images.zip',
  cookies: 'cookies.json',
} as const

export const WEBDAV_BACKUP_FILE_ALIASES: Partial<Record<string, string>> = {
  [WEBDAV_BACKUP_FILES.playlists]: 'lists.json',
  [WEBDAV_BACKUP_FILES.cookies]: 'accounts.json',
}

type BackupData = LX.ConfigFile.AllDataV3['data']
type BackupPart = {
  lastModified: number
  data: BackupData
}
// The selected resource pack replaces only its own files and metadata.
export const createWebDAVResourceZip = (
  domain: 'themes' | 'images', data: BackupData, lastModified: number,
  ownsSetting: (key: string) => boolean, previous?: string,
): string => {
  const metadataName = domain === 'themes' ? 'themes.json' : 'manifest.json'
  const ownsFile = (name: string) => domain === 'themes'
    ? name.startsWith('fonts/') : name.startsWith('theme_images/') || name.startsWith('backgrounds/')
  const priorFiles = previous ? parseZip(previous, true) : []
  const rawMetadata = priorFiles.find(file => file.name === metadataName)
  const prior = rawMetadata ? JSON.parse(rawMetadata.dataStr) as Record<string, unknown> : {}
  const { privateFiles: _oldFiles, privateStorageRoot: _oldRoot, ...priorData } = (prior.data ?? {}) as BackupData
  const settings = {
    ...Object.fromEntries(Object.entries(priorData.settings ?? {}).filter(([key]) => !ownsSetting(key))),
    ...data.settings,
  }
  const metadata = {
    ...prior, version: '3', lastModified,
    data: { ...priorData, settings, ...(domain === 'themes' ? { themesData: data.themesData } : {}) },
  }
  return uint8ToBase64(createZipBytes([
    { name: metadataName, data: JSON.stringify(metadata) },
    ...priorFiles.filter(file => file.name !== metadataName && !ownsFile(file.name)),
    ...(data.privateFiles ?? []).filter(file => ownsFile(file.path))
      .map(file => ({ name: file.path, data: base64ToUint8(file.data) })),
  ]))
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
          // Keep a present invalid value for the selected statistics restore to reject.
          playStats: value.playStats as LX.Player.PlayStatsItem[] | undefined,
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
    case WEBDAV_BACKUP_FILES.cookies:
      return {
        lastModified: envelope.lastModified,
        data:
          envelope.data && typeof envelope.data === 'object'
            ? { cookies: (envelope.data as BackupData).cookies }
            : {},
      }
    default:
      if (!envelope.data || typeof envelope.data !== 'object') throw new Error(`${name} 格式无效`)
      return { lastModified: envelope.lastModified, data: envelope.data as BackupData }
  }
}

export const parseWebDAVZipFile = (name: string, contentBase64: string): BackupPart => {
  const files = parseZip(contentBase64, true)
  const metadataName = name === WEBDAV_BACKUP_FILES.themes ? 'themes.json' : 'manifest.json'
  const metadata = files.find((file) => file.name === metadataName)
  if (!metadata) throw new Error(`${name} 缺少 ${metadataName}`)
  const part = parseWebDAVJsonFile(name, metadata.dataStr)
  part.data.privateFiles = files
    .filter((file) => file.name !== metadataName)
    .map((file) => ({ path: file.name, data: uint8ToBase64(file.data) }))
  return part
}
