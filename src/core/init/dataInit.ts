import { init as musicSdkInit } from '@/utils/musicSdk'
import { getUserLists, setUserList } from '@/core/list'
import { setNavActiveId, updateSetting } from '../common'
import { getViewPrevState } from '@/utils/data'
import { bootLog } from '@/utils/bootLog'
import { getDislikeInfo, setDislikeInfo } from '@/core/dislikeList'
import { unlink } from '@/utils/fs'
import { ensurePersistedAvatar } from '@/core/localAvatar'
import { TEMP_FILE_PATH } from '@/utils/tools'
import { getDownloadTasks } from '@/utils/data/download.ts'
import {
  preloadHomeFeeds,
  startHomeFeedPreload,
  visibleFeedSources,
  type FeedSource,
} from '@/screens/Home/Vertical/homeFeed'
import downloadActions from '@/store/download/action'
import { userLists } from '@/utils/listManage'
import { saveUserList } from '@/utils/data'

const REC_LIST_PREFIX = 'rec_'
const ALBUM_LIST_MARK = '_album_'

const isGeneratedList = (list: LX.List.UserListInfo): boolean =>
  list.id.startsWith(REC_LIST_PREFIX) ||
  (list.id.includes(ALBUM_LIST_MARK) && !!list.source && !!list.sourceListId)

const migrateRecListOrigins = async (): Promise<{ migrated: number; remaining: number }> => {
  let migrated = 0
  for (const list of userLists) {
    if (!isGeneratedList(list)) continue
    if (list.origin !== 'created') continue
    list.origin = 'collected'
    migrated++
  }
  if (migrated > 0) await saveUserList(userLists)
  const remaining = userLists.filter(
    (list) => isGeneratedList(list) && list.origin === 'created'
  ).length
  return { migrated, remaining }
}

export default async (appSetting: LX.AppSetting) => {
  void musicSdkInit()
  // Started first, awaited before the home screen is pushed: the feed must be in memory
  // before the first render, not read on mount.
  const savedFeedSource = appSetting['common.homeFeedSource'] as FeedSource
  const initialFeedSource = (() => {
    const visible = visibleFeedSources()
    return visible.some((item) => item.id === savedFeedSource) ? savedFeedSource : visible[0]?.id
  })()
  const homeFeedPreload = preloadHomeFeeds(initialFeedSource)
  bootLog('User list init...')
  setUserList(await getUserLists())
  setDislikeInfo(await getDislikeInfo())
  bootLog('User list inited.')

  const recOrigins = await migrateRecListOrigins()
  bootLog(`List origins migrated. count=${recOrigins.migrated} left=${recOrigins.remaining}`)

  bootLog('Download tasks init...')
  const savedTasks = await getDownloadTasks()
  downloadActions.setTasks(savedTasks)
  bootLog('Download tasks inited.')

  await homeFeedPreload
  if (initialFeedSource) startHomeFeedPreload(initialFeedSource)
  bootLog('Home feed snapshots preloaded.')

  setNavActiveId((await getViewPrevState()).id)
  const avatarPath = appSetting['my_page.localUserAvatar']
  if (avatarPath) {
    const persistedAvatar = await ensurePersistedAvatar(avatarPath)
    if (persistedAvatar !== avatarPath) {
      updateSetting({ 'my_page.localUserAvatar': persistedAvatar })
      bootLog(`Local avatar persisted. (${persistedAvatar ? 'migrated' : 'dropped dead path'})`)
    }
  }
  void unlink(TEMP_FILE_PATH)
}
