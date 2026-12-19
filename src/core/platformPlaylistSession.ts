import settingState from '@/store/setting/state'
import { captureQQSession, isCurrentQQAccount } from '@/utils/musicSdk/tx/qqSessionAccess'
import type { PlaylistPlatform } from './platformPlaylistRequests'

export interface PlaylistAccount {
  source: PlaylistPlatform
  version: number
  cookie: string
}
const sessions = {
  wy: { version: 0, cookie: '' },
  kg: { version: 0, cookie: '' },
}
let wyRotation: string | undefined

export const capturePlaylistAccount = (source: PlaylistPlatform): PlaylistAccount => {
  if (source === 'tx') {
    const { cookie, accountVersion } = captureQQSession()
    return { source, cookie, version: accountVersion }
  }
  const current = sessions[source]
  const cookie = settingState.setting[source === 'wy' ? 'common.wy_cookie' : 'common.kg_cookie']
  if (cookie !== current.cookie) {
    current.cookie = cookie
    if (source !== 'wy' || cookie !== wyRotation) current.version++
  }
  return { source, ...current }
}

export const isCurrentPlaylistAccount = (account: PlaylistAccount) =>
  account.source === 'tx'
    ? isCurrentQQAccount({ accountVersion: account.version })
    : capturePlaylistAccount(account.source).version === account.version

export const applyWyPlaylistSessionRotation = (
  account: PlaylistAccount,
  cookie: string,
  apply: () => void
) => {
  if (!isCurrentPlaylistAccount(account) || capturePlaylistAccount('wy').cookie !== account.cookie)
    return false
  wyRotation = cookie
  try {
    apply()
    capturePlaylistAccount('wy')
    return true
  } finally {
    wyRotation = undefined
  }
}
