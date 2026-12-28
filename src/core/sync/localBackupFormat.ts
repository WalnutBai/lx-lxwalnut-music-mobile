import { base64ToUint8, createZip, parseZip, uint8ToBase64 } from '@/theme/themes/zipUtils'

export const LOCAL_BACKUP_FILES = {
  themes: 'themes.zip',
  images: 'images.zip',
  other: 'lx_backup.lxmc',
} as const

type BackupData = LX.ConfigFile.AllDataV3['data']
const emptySelection = (): LX.ConfigFile.BackupSelection => ({
  lists: false,
  playStats: false,
  downloadTasks: false,
  settings: false,
  userApis: false,
  themes: false,
  images: false,
  cookies: false,
  webAccounts: false,
})

interface LocalBackupPart {
  type: 'local_backup_part_v1'
  part: 'themes' | 'images'
  lastModified: number
  data: BackupData
}

const createPart = (
  part: LocalBackupPart['part'],
  lastModified: number,
  data: BackupData
): LocalBackupPart => ({
  type: 'local_backup_part_v1',
  part,
  lastModified,
  data,
})

export const createThemesBackup = (data: BackupData, lastModified: number): string => {
  const files: Array<{ name: string; data: string | Uint8Array }> = [
    {
      name: 'themes.json',
      data: JSON.stringify(
        createPart('themes', lastModified, {
          selection: { ...emptySelection(), themes: true },
          themesData: data.themesData,
          privateStorageRoot: data.privateStorageRoot,
        })
      ),
    },
  ]
  for (const file of data.privateFiles ?? []) {
    if (file.path.startsWith('fonts/'))
      files.push({ name: file.path, data: base64ToUint8(file.data) })
  }
  return createZip(files)
}

export const createImagesBackup = (data: BackupData, lastModified: number): string => {
  const files: Array<{ name: string; data: string | Uint8Array }> = [
    {
      name: 'manifest.json',
      data: JSON.stringify(
        createPart('images', lastModified, {
          selection: { ...emptySelection(), images: true },
          privateStorageRoot: data.privateStorageRoot,
        })
      ),
    },
  ]
  for (const file of data.privateFiles ?? []) {
    if (file.path.startsWith('theme_images/') || file.path.startsWith('backgrounds/')) {
      files.push({ name: file.path, data: base64ToUint8(file.data) })
    }
  }
  return createZip(files)
}

const parsePart = (value: unknown, part: LocalBackupPart['part']): LocalBackupPart => {
  if (!value || typeof value !== 'object') throw new Error('本地备份格式无效')
  const record = value as Record<string, unknown>
  if (
    record.type !== 'local_backup_part_v1' ||
    record.part !== part ||
    typeof record.lastModified !== 'number' ||
    !record.data ||
    typeof record.data !== 'object'
  ) {
    throw new Error('本地备份格式无效')
  }
  return value as LocalBackupPart
}

const parseThemesBackup = (contentBase64: string): LocalBackupPart => {
  const files = parseZip(contentBase64)
  const metadata = files.find((file) => file.name === 'themes.json')
  if (!metadata) throw new Error('themes.zip 缺少 themes.json')
  const part = parsePart(JSON.parse(metadata.dataStr), 'themes')
  part.data.privateFiles = files
    .filter((file) => file.name !== 'themes.json')
    .map((file) => ({ path: file.name, data: uint8ToBase64(file.data) }))
  return part
}

const parseImagesBackup = (contentBase64: string): LocalBackupPart => {
  const files = parseZip(contentBase64)
  const metadata = files.find((file) => file.name === 'manifest.json')
  if (!metadata) throw new Error('images.zip 缺少 manifest.json')
  const part = parsePart(JSON.parse(metadata.dataStr), 'images')
  part.data.privateFiles = files
    .filter((file) => file.name !== 'manifest.json')
    .map((file) => ({ path: file.name, data: uint8ToBase64(file.data) }))
  return part
}

export const parseLocalZipBackup = (contentBase64: string): LocalBackupPart => {
  try {
    return parseThemesBackup(contentBase64)
  } catch {
    return parseImagesBackup(contentBase64)
  }
}

export const mergeLocalBackupData = (target: BackupData, source: BackupData): BackupData => {
  const keys = Object.keys(emptySelection()) as Array<keyof LX.ConfigFile.BackupSelection>
  const selection = Object.fromEntries(
    keys.map((key) => [key, !!target.selection?.[key] || !!source.selection?.[key]])
  ) as unknown as LX.ConfigFile.BackupSelection
  selection.userApis =
    (target.selection?.userApis ?? !!target.userApis) || (source.selection?.userApis ?? !!source.userApis)
  return {
    ...target,
    ...source,
    selection,
    privateFiles: [...(target.privateFiles ?? []), ...(source.privateFiles ?? [])],
  }
}

export const createOtherBackupData = (
  data: BackupData,
  selection: LX.ConfigFile.BackupSelection
): LX.ConfigFile.AllDataV3 => ({
  type: 'allData_v3',
  data: {
    ...data,
    selection: {
      ...selection,
      themes: false,
      images: false,
    },
    privateStorageRoot: undefined,
    privateFiles: undefined,
    themesData: undefined,
  },
})
