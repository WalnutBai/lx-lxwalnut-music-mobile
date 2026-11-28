import {
  copyFile,
  existsFile,
  extname,
  mkdir,
  privateStorageDirectoryPath,
  readDir,
  unlink,
} from '@/utils/fs'
import { log } from '@/utils/log'

const AVATAR_DIR = privateStorageDirectoryPath + '/avatars'
const AVATAR_FILE_PREFIX = 'avatar_'

const toFilePath = (path: string) =>
  path.startsWith('file://') ? path.slice('file://'.length) : path

const deleteStaleAvatars = async (keepPath: string) => {
  try {
    const files = await readDir(AVATAR_DIR)
    await Promise.all(
      files
        .filter(
          (file) =>
            file.isFile && file.name.startsWith(AVATAR_FILE_PREFIX) && file.path !== keepPath
        )
        .map((file) => unlink(file.path))
    )
  } catch (err: any) {
    log.warn(`[AVATAR] stale_cleanup_failed reason=${err?.message ?? 'unknown'}`)
  }
}

export const persistAvatar = async (sourcePath: string): Promise<string> => {
  const source = toFilePath(sourcePath)
  await mkdir(AVATAR_DIR)
  const ext = extname(source).toLowerCase() || 'jpg'
  const target = `${AVATAR_DIR}/${AVATAR_FILE_PREFIX}${Date.now()}.${ext}`
  await copyFile(source, target)
  void deleteStaleAvatars(target)
  return target
}

export const ensurePersistedAvatar = async (path: string): Promise<string> => {
  if (!path) return ''
  const filePath = toFilePath(path)
  if (!(await existsFile(filePath))) return ''
  if (filePath.startsWith(AVATAR_DIR + '/')) return filePath
  try {
    return await persistAvatar(filePath)
  } catch (err: any) {
    log.warn(`[AVATAR] migrate_failed reason=${err?.message ?? 'unknown'}`)
    return filePath
  }
}
