import state from './state'
import DownloadTask = LX.Download.DownloadTask
import { saveDownloadTasks } from '@/utils/data/download'
import { throttle } from '@/utils'
import { AppState } from 'react-native'

const throttledSave = throttle(() => {
  void saveDownloadTasks(state.tasks)
}, 1000)

AppState.addEventListener('change', (next) => {
  if (next === 'active') return
  throttledSave.flush()
})

const shouldSyncTaskChange = (updatedFields: Partial<DownloadTask>) => {
  const ignoredSyncKeys: Array<keyof DownloadTask> = [
    'progress',
    'status',
    'errorMsg',
    'metadataStatus',
  ]
  return Object.keys(updatedFields).some(
    (key) => !ignoredSyncKeys.includes(key as keyof DownloadTask)
  )
}

export default {
  setTasks(tasks: LX.Download.DownloadTask[]) {
    state.tasks = tasks
    global.app_event.download_list_changed()
  },
  addTask(task: DownloadTask) {
    state.tasks.unshift(task)
    global.app_event.download_list_changed()
    global.app_event.download_task_add(task)
    global.app_event.webdavSyncChanged('downloadTasks')
    throttledSave()
  },
  updateTasksStatus(ids: string[], updatedFields: Partial<DownloadTask>) {
    let changed = false
    for (const id of ids) {
      const taskIndex = state.tasks.findIndex((t) => t.id === id)
      if (taskIndex > -1) {
        Object.assign(state.tasks[taskIndex], updatedFields)
        changed = true
        if (updatedFields.status) {
          global.app_event.download_status_update({
            id,
            status: updatedFields.status,
            errorMsg: updatedFields.errorMsg,
          })
        }
      }
    }
    if (changed) {
      global.app_event.download_list_changed()
      if (shouldSyncTaskChange(updatedFields)) global.app_event.webdavSyncChanged('downloadTasks')
      throttledSave()
    }
  },
  updateTask(id: string, updatedFields: Partial<DownloadTask>) {
    const taskIndex = state.tasks.findIndex((t) => t.id === id)
    if (taskIndex > -1) {
      Object.assign(state.tasks[taskIndex], updatedFields)
      if (Object.keys(updatedFields).some((key) => key !== 'progress')) {
        global.app_event.download_list_changed()
      }
      if (updatedFields.progress) {
        global.app_event.download_progress_update({ id, progress: updatedFields.progress })
      }
      if (updatedFields.status) {
        global.app_event.download_status_update({
          id,
          status: updatedFields.status,
          errorMsg: updatedFields.errorMsg,
        })
      }
      if (updatedFields.metadataStatus) {
        global.app_event.download_metadata_update({
          id,
          metadataStatus: updatedFields.metadataStatus,
        })
      }
      if (updatedFields.quality) {
        global.app_event.download_quality_update?.({ id, quality: updatedFields.quality })
      }
      if (shouldSyncTaskChange(updatedFields)) global.app_event.webdavSyncChanged('downloadTasks')
      throttledSave()
    }
  },
  removeTask(id: string) {
    const index = state.tasks.findIndex((t) => t.id === id)
    if (index > -1) {
      state.tasks.splice(index, 1)
      global.app_event.download_list_changed()
      global.app_event.webdavSyncChanged('downloadTasks')
      throttledSave()
    }
  },
  removeTasks(ids: string[]) {
    if (ids.length === 0) return
    const idSet = new Set(ids)
    const before = state.tasks.length
    state.tasks = state.tasks.filter((t) => !idSet.has(t.id))
    if (state.tasks.length !== before) {
      global.app_event.download_list_changed()
      global.app_event.webdavSyncChanged('downloadTasks')
      throttledSave()
    }
  },
  clearTasks() {
    state.tasks = []
    global.app_event.download_list_changed()
    global.app_event.webdavSyncChanged('downloadTasks')
    throttledSave()
  },
}
