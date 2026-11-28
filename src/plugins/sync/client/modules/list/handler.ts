import { handleRemoteListAction, getLocalListData, setLocalListData } from '../../../listEvent'
import { removeSyncModeEvent, selectSyncMode } from '@/core/sync'
import { toMD5 } from '@/utils/tools'
import { registerEvent, unregisterEvent } from './localEvent'

const handler: LX.Sync.ClientSyncHandlerListActions<LX.Sync.Socket> = {
  async onListSyncAction(socket, action) {
    if (!socket.moduleReadys?.list) return
    await handleRemoteListAction(action)
  },

  async list_sync_get_md5(socket) {
    return toMD5(JSON.stringify(await getLocalListData()))
  },

  async list_sync_get_sync_mode(socket) {
    const unsubscribe = socket.onClose(() => {
      removeSyncModeEvent()
    })
    return selectSyncMode(socket.data.keyInfo.serverName, 'list').finally(unsubscribe)
  },

  async list_sync_get_list_data(socket) {
    return getLocalListData()
  },

  async list_sync_set_list_data(socket, data) {
    await setLocalListData(data)
  },

  async list_sync_finished(socket) {
    socket.moduleReadys.list = true
    registerEvent(socket)
    socket.onClose(() => {
      unregisterEvent()
    })
  },
}

export default handler
