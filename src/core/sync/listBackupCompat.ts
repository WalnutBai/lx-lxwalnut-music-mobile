const hasMusicShape = (value: unknown): value is LX.Music.MusicInfo => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  if (!('id' in value) || typeof value.id !== 'string' || !value.id) return false
  if (!('source' in value) || typeof value.source !== 'string' || !value.source) return false
  if (!('name' in value) || typeof value.name !== 'string') return false
  if (!('singer' in value) || typeof value.singer !== 'string') return false
  return (
    'meta' in value && !!value.meta && typeof value.meta === 'object' && !Array.isArray(value.meta)
  )
}

const hasMusicListShape = (value: unknown): value is LX.Music.MusicInfo[] =>
  Array.isArray(value) && value.every(hasMusicShape)

export const validateListBackup = (value: unknown): LX.List.ListDataFull => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('歌单备份不是有效对象，已拒绝覆盖本地歌单')
  }
  if (!('defaultList' in value) || !hasMusicListShape(value.defaultList)) {
    throw new Error('试听列表数据无效，已拒绝覆盖本地歌单')
  }
  if (!('loveList' in value) || !hasMusicListShape(value.loveList)) {
    throw new Error('收藏列表数据无效，已拒绝覆盖本地歌单')
  }
  if (!('userList' in value) || !Array.isArray(value.userList)) {
    throw new Error('自建列表数据无效，已拒绝覆盖本地歌单')
  }
  if ('tempList' in value && value.tempList !== undefined && !hasMusicListShape(value.tempList)) {
    throw new Error('临时列表数据无效，已拒绝覆盖本地歌单')
  }

  const ids = new Set<string>()
  for (const entry of value.userList) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('自建列表条目无效，已拒绝覆盖本地歌单')
    }
    if (!('id' in entry) || typeof entry.id !== 'string' || !entry.id) {
      throw new Error('自建列表缺少 ID，已拒绝覆盖本地歌单')
    }
    if (entry.id === 'default' || entry.id === 'love' || entry.id === 'temp' || ids.has(entry.id)) {
      throw new Error(`自建列表 ID 冲突：${entry.id}，已拒绝覆盖本地歌单`)
    }
    if (!('name' in entry) || typeof entry.name !== 'string' || !entry.name) {
      throw new Error(`自建列表 ${entry.id} 缺少名称，已拒绝覆盖本地歌单`)
    }
    if (!('list' in entry) || !hasMusicListShape(entry.list)) {
      throw new Error(`自建列表 ${entry.name} 的歌曲数据无效，已拒绝覆盖本地歌单`)
    }
    ids.add(entry.id)
  }

  return value as LX.List.ListDataFull
}

export const restoreListBackupSafely = async (
  value: unknown,
  readCurrent: () => Promise<LX.List.ListDataFull>,
  overwrite: (data: LX.List.ListDataFull) => Promise<void>
) => {
  const incoming = validateListBackup(value)
  const snapshot = await readCurrent()
  try {
    await overwrite(incoming)
  } catch (error: unknown) {
    try {
      await overwrite(snapshot)
    } catch (rollbackError: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      const rollbackMessage =
        rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
      throw new Error(`歌单恢复失败，且自动回滚失败：${message}；回滚错误：${rollbackMessage}`)
    }
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`歌单恢复失败，已自动恢复原有歌单：${message}`)
  }
}
