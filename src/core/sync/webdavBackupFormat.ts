import { base64ToUint8, createZip, parseZip, uint8ToBase64 } from '@/theme/themes/zipUtils'

export const WEBDAV_BACKUP_FILES = {
  lists: 'lists.json',
  playStats: 'play-stats.json',
  downloadTasks: 'download-tasks.json',
  settings: 'settings.json',
  themes: 'themes.zip',
  images: 'images.zip',
  cookies: 'cookies.json',
  webAccounts: 'web-accounts.json',
} as const

type BackupCategory = keyof typeof WEBDAV_BACKUP_FILES
type BackupData = LX.ConfigFile.AllDataV3['data']

export interface BackupPart {
  type: 'webdav_backup_part_v1'
  category: BackupCategory
  lastModified: number
  data: BackupData
}

export interface BackupFile {
  category: BackupCategory
  name: string
  content: string | Uint8Array
  binary: boolean
}

const createPart = (
  category: BackupCategory,
  lastModified: number,
  data: BackupData
): BackupPart => ({
  type: 'webdav_backup_part_v1',
  category,
  lastModified,
  data,
})

const createJsonPart = (
  category: Exclude<BackupCategory, 'themes' | 'images'>,
  lastModified: number,
  data: BackupData
): string => {
  let partData: BackupData = {}
  switch (category) {
    case 'lists':
      partData = { lists: data.lists }
      break
    case 'playStats':
      partData = { playHistory: data.playHistory, playStats: data.playStats }
      break
    case 'downloadTasks':
      partData = { downloadTasks: data.downloadTasks }
      break
    case 'settings':
      partData = {
        settings: data.settings,
        userApis: data.userApis,
        appStorage: data.appStorage,
        recognitionSource: data.recognitionSource,
        privateStorageRoot: data.privateStorageRoot,
      }
      break
    case 'cookies':
      partData = { cookies: data.cookies }
      break
    case 'webAccounts':
      partData = { webAccounts: data.webAccounts }
      break
  }
  return JSON.stringify(createPart(category, lastModified, partData))
}

const createThemesZip = (data: BackupData, lastModified: number): Uint8Array => {
  const files: Array<{ name: string; data: string | Uint8Array }> = [
    {
      name: 'themes.json',
      data: JSON.stringify(
        createPart('themes', lastModified, {
          themesData: data.themesData,
          privateStorageRoot: data.privateStorageRoot,
        })
      ),
    },
  ]
  for (const file of data.privateFiles ?? []) {
    if (file.path.startsWith('fonts/')) {
      files.push({ name: file.path, data: base64ToUint8(file.data) })
    }
  }
  return base64ToUint8(createZip(files))
}

const createImagesZip = (data: BackupData, lastModified: number): Uint8Array => {
  const files: Array<{ name: string; data: string | Uint8Array }> = [
    {
      name: 'manifest.json',
      data: JSON.stringify(createPart('images', lastModified, {})),
    },
  ]
  for (const file of data.privateFiles ?? []) {
    if (file.path.startsWith('theme_images/') || file.path.startsWith('backgrounds/')) {
      files.push({ name: file.path, data: base64ToUint8(file.data) })
    }
  }
  return base64ToUint8(createZip(files))
}

export const createWebDAVBackupFiles = (
  data: BackupData,
  selection: LX.ConfigFile.BackupSelection,
  lastModified: number
): BackupFile[] => {
  const files: BackupFile[] = []
  const jsonCategories = [
    'lists',
    'playStats',
    'downloadTasks',
    'settings',
    'cookies',
    'webAccounts',
  ] as const
  for (const category of jsonCategories) {
    if (!selection[category]) continue
    files.push({
      category,
      name: WEBDAV_BACKUP_FILES[category],
      content: createJsonPart(category, lastModified, data),
      binary: false,
    })
  }
  if (selection.themes) {
    files.push({
      category: 'themes',
      name: WEBDAV_BACKUP_FILES.themes,
      content: createThemesZip(data, lastModified),
      binary: true,
    })
  }
  if (selection.images) {
    files.push({
      category: 'images',
      name: WEBDAV_BACKUP_FILES.images,
      content: createImagesZip(data, lastModified),
      binary: true,
    })
  }
  return files
}

const isBackupPart = (value: unknown): value is BackupPart => {
  if (!value || typeof value !== 'object') return false
  return (
    'type' in value &&
    value.type === 'webdav_backup_part_v1' &&
    'category' in value &&
    typeof value.category === 'string' &&
    value.category in WEBDAV_BACKUP_FILES &&
    'lastModified' in value &&
    typeof value.lastModified === 'number' &&
    'data' in value &&
    !!value.data &&
    typeof value.data === 'object'
  )
}

export const parseJsonBackupPart = (content: string, category: BackupCategory): BackupPart => {
  const value: unknown = JSON.parse(content)
  if (!isBackupPart(value) || value.category !== category) {
    throw new Error(`${WEBDAV_BACKUP_FILES[category]} 格式无效`)
  }
  return value
}

export const parseZipBackupPart = (
  contentBase64: string,
  category: 'themes' | 'images'
): BackupPart => {
  const files = parseZip(contentBase64)
  const metadataName = category === 'themes' ? 'themes.json' : 'manifest.json'
  const metadata = files.find((file) => file.name === metadataName)
  if (!metadata) throw new Error(`${WEBDAV_BACKUP_FILES[category]} 缺少 ${metadataName}`)
  const part = parseJsonBackupPart(metadata.dataStr, category)
  part.data.privateFiles = files
    .filter((file) => file.name !== metadataName)
    .map((file) => ({ path: file.name, data: uint8ToBase64(file.data) }))
  return part
}

export const mergeBackupPart = (target: BackupData, part: BackupPart): BackupData => ({
  ...target,
  ...part.data,
})
