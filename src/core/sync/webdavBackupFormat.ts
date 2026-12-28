import { base64ToUint8, createZipBytes, parseZip, uint8ToBase64 } from '@/theme/themes/zipUtils'

type BackupData = LX.ConfigFile.AllDataV3['data']
type BackupPart = {
  lastModified: number
  data: BackupData
}
type ZipSnapshot = BackupPart & {
  files: ReturnType<typeof parseZip>
  metadata: Record<string, unknown>
}
// The selected resource pack replaces only its own files and metadata.
export const createWebDAVResourceZip = (
  domain: 'themes' | 'images', data: BackupData, lastModified: number,
  ownsSetting: (key: string) => boolean, previous?: string | ZipSnapshot, keepResources = false,
): string => {
  const metadataName = domain === 'themes' ? 'themes.json' : 'manifest.json'
  const ownsFile = (name: string) => domain === 'themes'
    ? name.startsWith('fonts/') : name.startsWith('theme_images/') || name.startsWith('backgrounds/')
  const snapshot = typeof previous === 'string' ? parseWebDAVZipFile(domain + '.zip', previous) : previous
  const priorFiles = snapshot?.files ?? []
  const prior = snapshot?.metadata ?? {}
  const { privateFiles: _oldFiles, privateStorageRoot: _oldRoot, ...priorData } = (prior.data ?? {}) as BackupData
  const settings = {
    ...Object.fromEntries(Object.entries(priorData.settings ?? {}).filter(([key]) => !ownsSetting(key))),
    ...data.settings,
  }
  const metadata = {
    ...prior, version: '3', lastModified,
    data: { ...priorData, settings, ...(domain === 'themes' && !keepResources ? { themesData: data.themesData } : {}) },
  }
  return uint8ToBase64(createZipBytes([
    { name: metadataName, data: JSON.stringify(metadata) },
    ...priorFiles.filter(file => file.name !== metadataName && (keepResources || !ownsFile(file.name))),
    ...(keepResources ? [] : data.privateFiles ?? []).filter(file => ownsFile(file.path))
      .map(file => ({ name: file.path, data: base64ToUint8(file.data) })),
  ]))
}

const parseEnvelope = (content: string) => {
  const value: unknown = JSON.parse(content)
  if (!value || typeof value !== 'object' || !('data' in value)) throw new Error('备份文件格式无效')
  const lastModified =
    'lastModified' in value && typeof value.lastModified === 'number' ? value.lastModified : 0
  return { lastModified, data: value.data, metadata: value as Record<string, unknown> }
}

export const parseWebDAVJsonFile = (name: 'play-stats.json' | 'playlists.json', content: string): BackupPart => {
  const envelope = parseEnvelope(content)
  if (name === 'play-stats.json' && (!envelope.data || typeof envelope.data !== 'object')) throw new Error(`${name} 格式无效`)
  const source = (name === 'playlists.json' ? envelope.metadata : envelope.data) as BackupData
  return {
    lastModified: envelope.lastModified,
    data: {
      playHistory: name === 'play-stats.json' || Array.isArray(source.playHistory) ? source.playHistory : undefined,
      // Keep a present invalid value for the selected statistics restore to reject.
      playStats: source.playStats,
    },
  }
}

export const parseWebDAVZipFile = (name: string, contentBase64: string): ZipSnapshot => {
  const files = parseZip(contentBase64, true)
  const metadataName = name === 'themes.zip' ? 'themes.json' : 'manifest.json'
  const metadataFile = files.find((file) => file.name === metadataName)
  if (!metadataFile) throw new Error(`${name} 缺少 ${metadataName}`)
  const { metadata, lastModified, data } = parseEnvelope(metadataFile.dataStr)
  if (!data || typeof data !== 'object') throw new Error(`${name} 格式无效`)
  return {
    metadata, files, lastModified,
    data: { ...data as BackupData, privateFiles: files
      .filter(file => file.name !== metadataName)
      .map(file => ({ path: file.name, data: uint8ToBase64(file.data) })) },
  }
}
