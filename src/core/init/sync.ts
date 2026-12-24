import { connectServer } from '@/plugins/sync'
import { updateSetting } from '@/core/common'
import { getSyncHost } from '@/plugins/sync/data'
import { isWebDAVLocalDataReady } from '@/core/sync/webdavReadiness'
import { triggerScheduledWebDAVSync } from '@/core/sync/webdavSync'

let scheduledSyncChecked = false
export default async (setting: LX.AppSetting) => {
  if (!scheduledSyncChecked && setting['sync.webdav.autoSync'] && setting['sync.webdav.url']) {
    if (isWebDAVLocalDataReady()) {
      scheduledSyncChecked = true
      void triggerScheduledWebDAVSync()
    }
  }
  if (!setting['sync.enable']) return

  const host = await getSyncHost()
  if (!host) {
    updateSetting({ 'sync.enable': false })
    return
  }
  void connectServer(host)
}
