import handleAuth from './auth'
import {
  connect as socketConnect,
  disconnect as socketDisconnect,
  sendSyncStatus,
  sendSyncMessage,
} from './client'
// import { getSyncHost } from '@/utils/data'
import log from '../log'
import { parseUrl } from './utils'
import { SYNC_CODE } from '../constants'

let connectId = 0

const handleConnect = async (host: string, authCode?: string) => {
  // const hostInfo = await getSyncHost()
  // console.log(hostInfo)
  // if (!hostInfo || !hostInfo.host || !hostInfo.port) throw new Error(SYNC_CODE.unknownServiceAddress)
  const id = connectId
  const urlInfo = parseUrl(host)
  await disconnectServer(false)
  if (id != connectId) return
  const keyInfo = await handleAuth(urlInfo, authCode)
  if (id != connectId) return
  socketConnect(urlInfo, keyInfo)
}
const handleDisconnect = async () => {
  await socketDisconnect()
}

const connectServer = async (host: string, authCode?: string) => {
  sendSyncStatus({
    status: false,
    message: SYNC_CODE.connecting,
  })
  const id = connectId
  return handleConnect(host, authCode).catch(async (err) => {
    if (id != connectId) return
    sendSyncStatus({
      status: false,
      message: err.message,
    })
    switch (err.message) {
      case SYNC_CODE.connectServiceFailed:
      case SYNC_CODE.missingAuthCode:
        break
      default:
        log.r_warn(`connect_failed reason=${err.message} action=retry_required`)
        break
    }

    // 错误已通过 sendSyncStatus 通知 UI，不再重新抛出，避免 unhandled rejection
  })
}

const disconnectServer = async (isResetStatus = true) =>
  handleDisconnect()
    .then(() => {
      if (isResetStatus) {
        connectId++
        sendSyncStatus({
          status: false,
          message: '',
        })
      }
    })
    .catch((err: any) => {
      log.error(`disconnect_failed reason=${err.message as string}`)
      sendSyncMessage(err.message as string)
    })

export { connectServer, disconnectServer }

export { getStatus } from './client'
