import { getData, saveData } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'

const DOWNLOAD_TASKS_KEY = storageDataPrefix.downloadList

// Imported paths belong to another installation and never represent a locally owned file.
const clearImportedPaths = (task: LX.Download.DownloadTask): LX.Download.DownloadTask => ({
  ...task,
  filePath: '',
  localFilePath: undefined,
  remotePath: undefined,
  remoteUrl: undefined,
  musicInfo: task.musicInfo?.source === 'local'
    ? { ...task.musicInfo, meta: { ...task.musicInfo.meta, filePath: '' } }
    : task.musicInfo,
})

const normalizeDownloadTasks = (tasks: LX.Download.DownloadTask[]): LX.Download.DownloadTask[] =>
  tasks.map((task) => {
    const normalized = task.status === 'downloading' || task.status === 'waiting'
      ? { ...task, status: 'paused' as const }
      : task
    return normalized.isRemoteSynced ? clearImportedPaths(normalized) : normalized
  })

export const normalizeDownloadTasksForSync = (
  tasks: LX.Download.DownloadTask[]
): LX.Download.DownloadTask[] =>
  tasks.map((task) => ({
    ...task,
    status: 'paused',
    errorMsg: '',
    isRemoteSynced: false,
    progress: {
      ...task.progress,
      percent: 0,
      speed: '',
      downloaded: 0,
    },
    metadataStatus: {
      cover: 'pending',
      lyric: 'pending',
      tags: 'pending',
    },
  }))

export const normalizeRemoteSyncedDownloadTasks = (
  tasks: LX.Download.DownloadTask[]
): LX.Download.DownloadTask[] =>
  normalizeDownloadTasksForSync(tasks).map((task) =>
    clearImportedPaths({ ...task, isRemoteSynced: true })
  )

export const getDownloadTasks = async (): Promise<LX.Download.DownloadTask[]> => {
  const tasks = await getData<LX.Download.DownloadTask[]>(DOWNLOAD_TASKS_KEY)
  return normalizeDownloadTasks(tasks || [])
}

export const saveDownloadTasks = async (tasks: LX.Download.DownloadTask[]) => {
  await saveData(DOWNLOAD_TASKS_KEY, tasks)
}
