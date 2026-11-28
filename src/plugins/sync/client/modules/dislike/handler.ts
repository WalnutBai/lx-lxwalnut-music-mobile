import {
  handleRemoteDislikeAction,
  getLocalDislikeData,
  setLocalDislikeData,
} from '../../../dislikeEvent'
import { removeSyncModeEvent, selectSyncMode } from '@/core/sync'
import { toMD5 } from '@/utils/tools'
import { registerEvent, unregisterEvent } from './localEvent'

const handler: LX.Sync.ClientSyncHandlerDislikeActions<LX.Sync.Socket> = {
  async onDislikeSyncAction(socket, action) {
    if (!socket.moduleReadys?.dislike) return
    await handleRemoteDislikeAction(action)
  },

  async dislike_sync_get_md5(socket) {
    return toMD5((await getLocalDislikeData()).trim())
  },

  async dislike_sync_get_sync_mode(socket) {
    const unsubscribe = socket.onClose(() => {
      removeSyncModeEvent()
    })
    return selectSyncMode(socket.data.keyInfo.serverName, 'dislike').finally(unsubscribe)
  },

  async dislike_sync_get_list_data(socket) {
    return getLocalDislikeData()
  },

  async dislike_sync_set_list_data(socket, data) {
    await setLocalDislikeData(data)
  },

  async dislike_sync_finished(socket) {
    socket.moduleReadys.dislike = true
    registerEvent(socket)
    socket.onClose(() => {
      unregisterEvent()
    })
  },
}

export default handler
