import {
  getUserLists as getUserListsFromStore,
  getStoredUserLists,
  getStoredListMusics,
  overwriteListPosition,
  overwriteListUpdateInfo,
  removeListPosition,
  removeListUpdateInfo,
} from '@/utils/data'
import { arrPush, arrPushByPosition, arrUnshift } from '@/utils/common'
import { LIST_IDS } from '@/config/constant'
import settingState from '@/store/setting/state'

export const userLists: LX.List.UserListInfo[] = []
export const allMusicList = new Map<string, LX.Music.MusicInfo[]>()

export const setUserLists = (lists: LX.List.UserListInfo[]) => {
  userLists.splice(0, userLists.length, ...lists)
  return userLists
}

export const setMusicList = (
  listId: string,
  musicList: LX.Music.MusicInfo[]
): LX.Music.MusicInfo[] => {
  allMusicList.set(listId, musicList)
  return musicList
}

const removeMusicList = (id: string) => {
  allMusicList.delete(id)
}

const createUserList = (
  { name, id, source, sourceListId, locationUpdateTime, origin }: LX.List.UserListInfo,
  position: number
) => {
  if (position < 0 || position >= userLists.length) {
    userLists.push({
      name,
      id,
      source,
      sourceListId,
      locationUpdateTime,
      origin,
    })
  } else {
    userLists.splice(position, 0, {
      name,
      id,
      source,
      sourceListId,
      locationUpdateTime,
      origin,
    })
  }
}

const updateList = ({
  name,
  id,
  source,
  sourceListId,
  locationUpdateTime,
  origin,
}: LX.List.UserListInfo & { meta?: { id?: string } }) => {
  let index
  switch (id) {
    case LIST_IDS.DEFAULT:
    case LIST_IDS.LOVE:
      break
    case LIST_IDS.TEMP:
    default:
      index = userLists.findIndex((l) => l.id == id)
      if (index < 0) return
      userLists.splice(index, 1, {
        ...userLists[index],
        name,
        source,
        sourceListId,
        locationUpdateTime,
        origin,
      })
      break
  }
}

const removeUserList = (id: string) => {
  const index = userLists.findIndex((l) => l.id == id)
  if (index < 0) return
  userLists.splice(index, 1)
}

const overwriteUserList = (lists: LX.List.UserListInfo[]) => {
  userLists.splice(0, userLists.length, ...lists)
}

export const getUserLists = async (canApply = () => true) => {
  const lists = await getUserListsFromStore()
  return canApply() ? setUserLists(lists) : lists
}

export const listDataOverwrite = ({
  defaultList,
  loveList,
  userList,
  tempList,
}: MakeOptional<LX.List.ListDataFull, 'tempList'>): string[] => {
  const updatedListIds: string[] = []
  const newUserIds: string[] = []
  const newUserListInfos = userList.map(({ list, ...listInfo }) => {
    if (allMusicList.has(listInfo.id)) updatedListIds.push(listInfo.id)
    newUserIds.push(listInfo.id)
    setMusicList(listInfo.id, list)
    return listInfo
  })
  for (const list of userLists) {
    if (!allMusicList.has(list.id) || newUserIds.includes(list.id)) continue
    removeMusicList(list.id)
    updatedListIds.push(list.id)
  }
  overwriteUserList(newUserListInfos)

  if (allMusicList.has(LIST_IDS.DEFAULT)) updatedListIds.push(LIST_IDS.DEFAULT)
  setMusicList(LIST_IDS.DEFAULT, defaultList)
  setMusicList(LIST_IDS.LOVE, loveList)
  updatedListIds.push(LIST_IDS.LOVE)
  if (tempList && allMusicList.has(LIST_IDS.TEMP)) {
    setMusicList(LIST_IDS.TEMP, tempList)
    updatedListIds.push(LIST_IDS.TEMP)
  }

  const newIds = [LIST_IDS.DEFAULT, LIST_IDS.LOVE, ...userList.map((l) => l.id)]
  if (tempList) newIds.push(LIST_IDS.TEMP)
  void overwriteListPosition(newIds)
  void overwriteListUpdateInfo(newIds)
  return updatedListIds
}

export const userListCreate = ({
  name,
  id,
  source,
  sourceListId,
  position,
  locationUpdateTime,
  origin,
}: {
  name: string
  id: string
  source?: LX.OnlineSource
  sourceListId?: string
  position: number
  locationUpdateTime: number | null
  origin?: LX.List.UserListInfo['origin']
}) => {
  if (userLists.some((item) => item.id == id)) return
  const newList: LX.List.UserListInfo = {
    name,
    id,
    source,
    sourceListId,
    locationUpdateTime,
    origin,
  }
  createUserList(newList, position)
}

export const userListsRemove = (ids: string[]) => {
  const changedIds = []
  for (const id of ids) {
    removeUserList(id)
    if (!allMusicList.has(id)) continue
    removeMusicList(id)
    void removeListPosition(id)
    void removeListUpdateInfo(id)
    changedIds.push(id)
  }
  return changedIds
}

export const userListsUpdate = (listInfos: LX.List.UserListInfo[]) => {
  for (const info of listInfos) {
    updateList(info)
  }
}

export const userListsUpdatePosition = (position: number, ids: string[]) => {
  const newUserLists = [...userLists]
  const updateLists: LX.List.UserListInfo[] = []
  const map = new Map<string, LX.List.UserListInfo>()
  for (const item of newUserLists) map.set(item.id, item)
  for (const id of ids) {
    const listInfo = map.get(id)!
    listInfo.locationUpdateTime = Date.now()
    updateLists.push(listInfo)
    map.delete(id)
  }

  newUserLists.splice(0, newUserLists.length, ...newUserLists.filter((mInfo) => map.has(mInfo.id)))
  newUserLists.splice(Math.min(position, newUserLists.length), 0, ...updateLists)
  setUserLists(newUserLists)
}

export const getListMusicSync = (id: string | null) => {
  return id ? (allMusicList.get(id) ?? []) : []
}

/**
 * Get songs in list
 * @param listId
 */
export const getListMusics = async (listId: string, canApply = () => true): Promise<LX.Music.MusicInfo[]> => {
  if (!listId) return []
  if (allMusicList.has(listId)) return allMusicList.get(listId)!

  const stored = await getStoredListMusics(listId)
  const list = Array.isArray(stored) ? stored : []
  return canApply() ? setMusicList(listId, list) : list
}

const getKnownPlaylistBase = async () => {
  const setting = settingState.setting
  if (!setting['sync.webdav.url']) return
  const { contentTarget, getRecord, localPlaylistBase } = require('@/core/sync/webdavSharedState') as typeof import('@/core/sync/webdavSharedState')
  return localPlaylistBase(await getRecord(contentTarget(setting, 'playlists.json')))
}

export const loadUserListsForEdit = async () => {
  const lists = await getStoredUserLists(true)
  if (lists == null && (userLists.length || (await getKnownPlaylistBase())?.userList.length)) {
    throw new Error('本地歌单目录缺失')
  }
  setUserLists(lists ?? [])
}

export const getListMusicsForEdit = async (listId: string): Promise<LX.Music.MusicInfo[]> => {
  const cached = allMusicList.get(listId)
  // An empty cache may be a UI fallback for a failed read. Only edits need to check storage.
  if (cached?.length) return cached
  const list = await getStoredListMusics(listId, true)
  if (list == null) {
    const base = listId === LIST_IDS.TEMP ? undefined : await getKnownPlaylistBase()
    const tracks = listId === LIST_IDS.DEFAULT ? base?.defaultList : listId === LIST_IDS.LOVE
      ? base?.loveList : base?.userList.find(item => item.id === listId)?.list
    if (tracks?.length) throw new Error('本地歌单歌曲数据缺失')
  } else if (!Array.isArray(list)) throw new Error('本地歌单歌曲数据无效')
  return setMusicList(listId, list ?? [])
}

export const listMusicOverwrite = async (
  listId: string,
  musicInfos: LX.Music.MusicInfo[]
): Promise<string[]> => {
  const seen = new Set<string>()
  const deduped = musicInfos.filter((item) => {
    if (!item.id || seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
  setMusicList(listId, deduped)
  return [listId]
}

const addMusicToList = (
  id: string,
  targetList: LX.Music.MusicInfo[],
  musicInfos: LX.Music.MusicInfo[],
  addMusicLocationType: LX.AddMusicLocationType
): string[] => {
  const listSet = new Set<string>()
  for (const item of targetList) listSet.add(item.id)
  musicInfos = musicInfos.filter((item) => {
    if (listSet.has(item.id)) return false
    listSet.add(item.id)
    return true
  })

  switch (addMusicLocationType) {
    case 'top':
      arrUnshift(targetList, musicInfos)
      break
    case 'bottom':
    default:
      arrPush(targetList, musicInfos)
      break
  }
  setMusicList(id, targetList)
  return [id]
}

export const listMusicAdd = async (
  id: string,
  musicInfos: LX.Music.MusicInfo[],
  addMusicLocationType: LX.AddMusicLocationType
) => addMusicToList(id, await getListMusicsForEdit(id), musicInfos, addMusicLocationType)

const removeMusicFromList = (listId: string, targetList: LX.Music.MusicInfo[], ids: string[]): string[] => {
  const idsToRemove = new Set(ids)
  const newList = targetList.filter((mInfo) => !idsToRemove.has(mInfo.id))
  targetList.splice(0, targetList.length, ...newList)
  return [listId]
}

export const listMusicRemove = async (listId: string, ids: string[]) =>
  removeMusicFromList(listId, await getListMusicsForEdit(listId), ids)

export const listMusicMove = async (
  fromId: string,
  toId: string,
  musicInfos: LX.Music.MusicInfo[],
  addMusicLocationType: LX.AddMusicLocationType
): Promise<string[]> => {
  const from = await getListMusicsForEdit(fromId)
  const to = fromId === toId ? from : await getListMusicsForEdit(toId)
  return [
    ...removeMusicFromList(fromId, from, musicInfos.map(musicInfo => musicInfo.id)),
    ...addMusicToList(toId, to, musicInfos, addMusicLocationType),
  ]
}

export const listMusicUpdateInfo = async (
  musicInfos: LX.List.ListActionMusicUpdate
): Promise<string[]> => {
  const updateListIds = new Set<string>()
  await Promise.all([...new Set(musicInfos.map(item => item.id))].map(getListMusicsForEdit))
  for (const { id, musicInfo } of musicInfos) {
    const targetList = allMusicList.get(id)!
    if (!targetList.length) continue
    const index = targetList.findIndex((l) => l.id == musicInfo.id)
    if (index < 0) continue

    const existingInfo = targetList[index]
    const newInfo = {
      ...existingInfo,
      ...musicInfo,
      meta: { ...existingInfo.meta, ...musicInfo.meta },
    }
    targetList.splice(index, 1, newInfo)
    updateListIds.add(id)
  }
  return Array.from(updateListIds)
}

export const listMusicUpdatePosition = async (
  listId: string,
  position: number,
  ids: string[]
): Promise<string[]> => {
  const targetList = await getListMusicsForEdit(listId)
  const infos: LX.Music.MusicInfo[] = []
  const map = new Map<string, LX.Music.MusicInfo>()
  for (const item of targetList) map.set(item.id, item)
  for (const id of ids) {
    const info = map.get(id)
    if (info) {
      infos.push(info)
      map.delete(id)
    }
  }

  const list = targetList.filter((mInfo) => map.has(mInfo.id))
  arrPushByPosition(list, infos, Math.min(position, list.length))
  targetList.splice(0, targetList.length, ...list)
  return [listId]
}

export const listMusicClear = async (ids: string[]): Promise<string[]> => {
  const builtIn = new Set<string>([LIST_IDS.DEFAULT, LIST_IDS.LOVE, LIST_IDS.TEMP])
  if (ids.some(id => !builtIn.has(id))) await loadUserListsForEdit()
  const changedIds: string[] = []
  for (const id of new Set(ids)) {
    if (!builtIn.has(id) && !userLists.some(list => list.id === id)) continue
    // An explicit clear must persist [] even when the empty UI cache came from damaged storage.
    const stored = await getStoredListMusics(id)
    if (Array.isArray(stored) && !stored.length && !allMusicList.get(id)?.length) continue
    changedIds.push(id)
  }
  for (const id of changedIds) setMusicList(id, [])
  return changedIds
}
