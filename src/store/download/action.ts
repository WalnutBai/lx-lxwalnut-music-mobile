import state from './state'
import DownloadTask = LX.Download.DownloadTask
import { saveDownloadTasks } from '@/utils/data/download'
import { throttle } from '@/utils'

const throttledSave = throttle(() => {
  void saveDownloadTasks(state.tasks)
}, 1000)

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
  // 批量更新多个任务的状态，仅触发一次列表刷新（避免大量任务时逐个 updateTask 造成多次全量重渲染卡顿）。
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
      // ⚠️ 只有 progress 变化时**不刷新整表**：
      // 下载进度每跳一次都会调到这里（多条并发任务时每秒十余次），而 useDownloadTasks 会因此
      // 重建整个 data 数组 → VirtualizedList 的 componentDidUpdate 每次都重算渲染窗口，
      // 滚动中窗口一旦被算成空/算到错误区间就会整列空白。
      // 进度由 ListItem 自己订阅的 download_progress_update 更新，父级无需重渲染；
      // status / metadataStatus / quality / localFilePath 等变化仍需刷新（Header 按钮与行样式依赖）。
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
  // 批量删除指定任务（一次性事件 + 落盘），用于「清空等待队列」等场景，避免逐个 removeTask 造成多次全量重渲染。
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
