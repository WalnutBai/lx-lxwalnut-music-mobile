import Event from './Event'
import { saveUserList, removeListMusics, saveListMusics } from '@/utils/data'
import {
  userLists,
  userListCreate,
  userListsUpdate,
  userListsRemove,
  userListsUpdatePosition,
  listDataOverwrite,
  listMusicOverwrite,
  listMusicAdd,
  listMusicMove,
  listMusicRemove,
  listMusicUpdateInfo,
  listMusicUpdatePosition,
  listMusicClear,
  allMusicList,
} from '@/utils/listManage'
import { LIST_IDS } from '@/config/constant'
import { setActiveList, setUserList } from '@/core/list'
import listState from '@/store/list/state'
import { logOperation } from '@/core/sync/opQueue'
const markListsChanged = () => global.app_event.webdavSyncChanged('lists')

const updateUserList = async (userLists: LX.List.UserListInfo[]) => {
  await saveUserList(userLists)
  setUserList(userLists)
}

const checkListExist = (changedIds: string[]) => {
  const index = changedIds.indexOf(listState.activeListId)
  if (index < 0 || listState.allList.some((l) => l.id == listState.activeListId)) return
  setActiveList(LIST_IDS.DEFAULT)
}

export const checkUpdateList = async (changedIds: string[]) => {
  if (!changedIds.length) return
  await saveListMusics(
    changedIds.map((id) => ({ id, musics: allMusicList.get(id) as LX.List.ListMusics }))
  )
  global.app_event.myListMusicUpdate(changedIds)
}

const fixListIdType = (lists: LX.List.UserListInfo[] | LX.List.UserListInfoFull[]) => {
  for (const list of lists) {
    if (typeof list.sourceListId == 'number') {
      list.sourceListId = String(list.sourceListId)
      if (typeof list.id == 'number') {
        list.id = String(list.id)
      }
    }
  }
}

export class ListEvent extends Event {
  // list_music_changed(ids: string[]) {
  //   this.emit('list_music_changed', ids)
  // }

  daily_rec_music_replace(oldMusicInfoId: string, newMusicInfo: LX.Music.MusicInfoOnline | null) {
    this.emit('daily_rec_music_replace', oldMusicInfoId, newMusicInfo)
  }
  async list_data_overwrite(
    listData: MakeOptional<LX.List.ListDataFull, 'tempList'>,
    isRemote: boolean = false
  ) {
    fixListIdType(listData.userList)
    const oldIds = userLists.map((l) => l.id)
    const changedIds = listDataOverwrite(listData)
    await updateUserList(userLists)
    const removedList = oldIds.filter((id) => !allMusicList.has(id))
    if (removedList.length) await removeListMusics(removedList)
    const allListIds = [LIST_IDS.DEFAULT, LIST_IDS.LOVE, ...userLists.map((l) => l.id)]
    if (changedIds.includes(LIST_IDS.TEMP)) allListIds.push(LIST_IDS.TEMP)
    await saveListMusics([
      ...allListIds.map((id) => ({ id, musics: allMusicList.get(id) as LX.List.ListMusics })),
    ])
    global.app_event.myListMusicUpdate(changedIds)
    this.emit('list_data_overwrite', listData, isRemote)
    checkListExist(changedIds)
    if (!isRemote) {
      await logOperation({ action: 'list_data_overwrite', data: listData })
      markListsChanged()
    }
  }

  async list_create(position: number, lists: LX.List.UserListInfo[], isRemote: boolean = false) {
    fixListIdType(lists)
    for (const list of lists) {
      userListCreate({ ...list, position })
    }
    await updateUserList(userLists)
    this.emit('list_create', position, lists, isRemote)
    if (!isRemote) {
      await logOperation({ action: 'list_create', data: { position, listInfos: lists } })
      markListsChanged()
    }
  }

  async list_remove(ids: string[], isRemote: boolean = false) {
    const changedIds = userListsRemove(ids)
    await updateUserList(userLists)
    await removeListMusics(ids)
    this.emit('list_remove', ids, isRemote)
    global.app_event.myListMusicUpdate(changedIds)
    checkListExist(changedIds)
    if (!isRemote) {
      await logOperation({ action: 'list_remove', data: ids })
      markListsChanged()
    }
  }
  async list_update(lists: LX.List.UserListInfo[], isRemote: boolean = false) {
    userListsUpdate(lists)
    await updateUserList(userLists)
    this.emit('list_update', lists, isRemote)
    if (!isRemote) {
      await logOperation({ action: 'list_update', data: lists })
      markListsChanged()
    }
  }
  async list_update_position(position: number, ids: string[], isRemote: boolean = false) {
    userListsUpdatePosition(position, ids)
    await updateUserList(userLists)
    this.emit('list_update_position', position, ids, isRemote)
    if (!isRemote) {
      await logOperation({ action: 'list_update_position', data: { position, ids } })
      markListsChanged()
    }
  }
  async list_music_overwrite(
    listId: string,
    musicInfos: LX.Music.MusicInfo[],
    isRemote: boolean = false
  ) {
    const changedIds = await listMusicOverwrite(listId, musicInfos)
    await checkUpdateList(changedIds)
    this.emit('list_music_overwrite', listId, musicInfos, isRemote)
    if (!isRemote && listId !== LIST_IDS.TEMP) {
      await logOperation({ action: 'list_music_overwrite', data: { listId, musicInfos } })
      markListsChanged()
    }
  }
  async list_music_add(
    listId: string,
    musicInfos: LX.Music.MusicInfo[],
    addMusicLocationType: LX.AddMusicLocationType,
    isRemote: boolean = false
  ) {
    const changedIds = await listMusicAdd(listId, musicInfos, addMusicLocationType)
    await checkUpdateList(changedIds)
    this.emit('list_music_add', listId, musicInfos, addMusicLocationType, isRemote)
    if (!isRemote) {
      await logOperation({
        action: 'list_music_add',
        data: { id: listId, musicInfos, addMusicLocationType },
      })
      markListsChanged()
    }
  }
  async list_music_move(
    fromId: string,
    toId: string,
    musicInfos: LX.Music.MusicInfo[],
    addMusicLocationType: LX.AddMusicLocationType,
    isRemote: boolean = false
  ) {
    const changedIds = await listMusicMove(fromId, toId, musicInfos, addMusicLocationType)
    await checkUpdateList(changedIds)
    this.emit('list_music_move', fromId, toId, musicInfos, addMusicLocationType, isRemote)
    if (!isRemote) {
      await logOperation({
        action: 'list_music_move',
        data: { fromId, toId, musicInfos, addMusicLocationType },
      })
      markListsChanged()
    }
  }
  async list_music_remove(listId: string, ids: string[], isRemote: boolean = false) {
    const changedIds = await listMusicRemove(listId, ids)
    await checkUpdateList(changedIds)
    this.emit('list_music_remove', listId, ids, isRemote)
    if (!isRemote && listId !== LIST_IDS.TEMP) {
      await logOperation({ action: 'list_music_remove', data: { listId, ids } })
      markListsChanged()
    }
  }

  async list_music_update(musicInfos: LX.List.ListActionMusicUpdate, isRemote: boolean = false) {
    if (!musicInfos.length) return
    const changedIds = await listMusicUpdateInfo(musicInfos)
    await checkUpdateList(changedIds)

    const persistentMusicInfos = musicInfos.filter((item) => item.id !== LIST_IDS.TEMP)
    this.emit('list_music_update', musicInfos, isRemote)
    if (!isRemote && persistentMusicInfos.length) {
      await logOperation({ action: 'list_music_update', data: persistentMusicInfos })
      markListsChanged()
    }
  }
  async list_music_clear(ids: string[], isRemote: boolean = false) {
    const changedIds = await listMusicClear(ids)
    await checkUpdateList(changedIds)
    this.emit('list_music_clear', ids, isRemote)
    if (!isRemote) {
      await logOperation({ action: 'list_music_clear', data: ids })
      markListsChanged()
    }
  }
  async list_music_update_position(
    listId: string,
    position: number,
    ids: string[],
    isRemote: boolean = false
  ) {
    const changedIds = await listMusicUpdatePosition(listId, position, ids)
    await checkUpdateList(changedIds)
    this.emit('list_music_update_position', listId, position, ids, isRemote)
    if (!isRemote && listId !== LIST_IDS.TEMP) {
      await logOperation({ action: 'list_music_update_position', data: { listId, position, ids } })
      markListsChanged()
    }
  }
}

type EventMethods = Omit<EventType, keyof Event>
declare class EventType extends ListEvent {
  on<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
  off<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
}

export type ListEventTypes = Omit<EventType, keyof Omit<Event, 'on' | 'off'>>

export const createListEventHub = (): ListEventTypes => {
  return new ListEvent()
}
