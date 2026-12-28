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
  getListMusicsForEdit,
  loadUserListsForEdit,
} from '@/utils/listManage'
import { LIST_IDS } from '@/config/constant'
import { setActiveList, setUserList } from '@/core/list'
import listState from '@/store/list/state'
const markListsChanged = () => global.app_event.webdavSyncChanged('lists')

let pendingListWrite: Promise<void> = Promise.resolve()
const queueListWrite = <T>(task: () => Promise<T>): Promise<T> => {
  const current = pendingListWrite.then(task)
  pendingListWrite = current.then(() => {}, () => {})
  return current
}


const updateUserList = async (userLists: LX.List.UserListInfo[]) => {
  await saveUserList(userLists)
  setUserList(userLists)
}

const checkListExist = (changedIds: string[]) => {
  const index = changedIds.indexOf(listState.activeListId)
  if (index < 0 || listState.allList.some((l) => l.id == listState.activeListId)) return
  setActiveList(LIST_IDS.DEFAULT)
}

const checkUpdateList = async (changedIds: string[]) => {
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

class ListEvent extends Event {
  // list_music_changed(ids: string[]) {
  //   this.emit('list_music_changed', ids)
  // }

  daily_rec_music_replace(oldMusicInfoId: string, newMusicInfo: LX.Music.MusicInfoOnline | null) {
    this.emit('daily_rec_music_replace', oldMusicInfoId, newMusicInfo)
  }
  readWebDAVLists<T>(read: () => Promise<T>) {
    return queueListWrite(read)
  }

  repairWebDAVListMusics<T>(prepare: () => Promise<{ data: T; repairs: Array<{ id: string; musics: LX.List.ListMusics }> }>, current: () => boolean) {
    return queueListWrite(async () => {
      const { data, repairs } = await prepare()
      const check = () => { if (!current()) throw new Error('歌单已变化，请重新查看') }
      check()
      if (!repairs.length) return { data, repaired: false }
      await saveListMusics(repairs, check)
      for (const { id, musics } of repairs) {
        await listMusicOverwrite(id, musics)
        this.emit('list_music_overwrite', id, musics, true)
      }
      global.app_event.myListMusicUpdate(repairs.map(({ id }) => id))
      return { data, repaired: true }
    })
  }

  applyWebDAVLists(prepare: () => Promise<{
    incoming: LX.List.ListDataFull
    previous: LX.List.ListDataFull
  } | undefined>) {
    return queueListWrite(async () => {
      const data = await prepare()
      if (!data) return false
      const overwrite = ListEvent.prototype.list_data_overwrite
      fixListIdType(data.incoming.userList)
      const songLists = (value: LX.List.ListDataFull): Array<[string, LX.List.ListMusics]> => [
        [LIST_IDS.DEFAULT, value.defaultList], [LIST_IDS.LOVE, value.loveList], [LIST_IDS.TEMP, value.tempList],
        ...value.userList.map(list => [list.id, list.list] as [string, LX.List.ListMusics]),
      ]
      const previous = new Map(songLists(data.previous))
      const changed = new Set(songLists(data.incoming).filter(([id, songs]) =>
        previous.get(id) !== songs && JSON.stringify(previous.get(id)) !== JSON.stringify(songs)).map(([id]) => id))
      try {
        await overwrite.call(this, data.incoming, true, changed)
      } catch (error) {
        await overwrite.call(this, data.previous, true)
        throw error
      }
      return true
    })
  }

  async list_data_overwrite(
    listData: MakeOptional<LX.List.ListDataFull, 'tempList'>,
    isRemote: boolean = false,
    writeIds?: ReadonlySet<string>,
  ) {
    fixListIdType(listData.userList)
    const oldIds = userLists.map((l) => l.id)
    const changedIds = listDataOverwrite(listData)
    await updateUserList(userLists)
    const removedList = oldIds.filter((id) => !allMusicList.has(id))
    if (removedList.length) await removeListMusics(removedList)
    const allListIds = [LIST_IDS.DEFAULT, LIST_IDS.LOVE, ...userLists.map((l) => l.id)]
    if (changedIds.includes(LIST_IDS.TEMP)) allListIds.push(LIST_IDS.TEMP)
    const toWrite = writeIds ? allListIds.filter(id => writeIds.has(id)) : allListIds
    if (toWrite.length) await saveListMusics(toWrite.map(id => ({ id, musics: allMusicList.get(id) as LX.List.ListMusics })))
    global.app_event.myListMusicUpdate(changedIds)
    this.emit('list_data_overwrite', listData, isRemote)
    checkListExist(changedIds)
    if (!isRemote) markListsChanged()
  }

  async list_create(position: number, lists: LX.List.UserListInfo[], isRemote: boolean = false) {
    await loadUserListsForEdit()
    fixListIdType(lists)
    for (const list of lists) {
      userListCreate({ ...list, position })
    }
    await updateUserList(userLists)
    this.emit('list_create', position, lists, isRemote)
    if (!isRemote) markListsChanged()
  }

  async list_remove(ids: string[], isRemote: boolean = false) {
    await loadUserListsForEdit()
    const changedIds = userListsRemove(ids)
    await updateUserList(userLists)
    await removeListMusics(ids)
    this.emit('list_remove', ids, isRemote)
    global.app_event.myListMusicUpdate(changedIds)
    checkListExist(changedIds)
    if (!isRemote) markListsChanged()
  }
  async list_update(lists: LX.List.UserListInfo[], isRemote: boolean = false) {
    await loadUserListsForEdit()
    userListsUpdate(lists)
    await updateUserList(userLists)
    this.emit('list_update', lists, isRemote)
    if (!isRemote) markListsChanged()
  }
  async list_update_position(position: number, ids: string[], isRemote: boolean = false) {
    await loadUserListsForEdit()
    userListsUpdatePosition(position, ids)
    await updateUserList(userLists)
    this.emit('list_update_position', position, ids, isRemote)
    if (!isRemote) markListsChanged()
  }
  editListMusics(listId: string, edit: (current: LX.Music.MusicInfo[]) => LX.Music.MusicInfo[] | undefined) {
    return queueListWrite(async () => {
      if (listId !== LIST_IDS.DEFAULT && listId !== LIST_IDS.LOVE && listId !== LIST_IDS.TEMP &&
          !userLists.some(list => list.id === listId)) throw new Error('Playlist no longer exists')
      const next = edit(await getListMusicsForEdit(listId))
      if (next) await ListEvent.prototype.list_music_overwrite.call(this, listId, next)
    })
  }

  async list_music_overwrite(
    listId: string,
    musicInfos: LX.Music.MusicInfo[],
    isRemote: boolean = false
  ) {
    const changedIds = await listMusicOverwrite(listId, musicInfos)
    await checkUpdateList(changedIds)
    this.emit('list_music_overwrite', listId, musicInfos, isRemote)
    if (!isRemote && listId !== LIST_IDS.TEMP) markListsChanged()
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
    if (!isRemote) markListsChanged()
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
    if (!isRemote) markListsChanged()
  }
  async list_music_remove(listId: string, ids: string[], isRemote: boolean = false) {
    const changedIds = await listMusicRemove(listId, ids)
    await checkUpdateList(changedIds)
    this.emit('list_music_remove', listId, ids, isRemote)
    if (!isRemote && listId !== LIST_IDS.TEMP) markListsChanged()
  }

  async list_music_update(musicInfos: LX.List.ListActionMusicUpdate, isRemote: boolean = false) {
    if (!musicInfos.length) return
    const changedIds = await listMusicUpdateInfo(musicInfos)
    await checkUpdateList(changedIds)

    this.emit('list_music_update', musicInfos, isRemote)
    if (!isRemote && musicInfos.some(item => item.id !== LIST_IDS.TEMP)) markListsChanged()
  }
  async list_music_clear(ids: string[], isRemote: boolean = false) {
    const changedIds = await listMusicClear(ids)
    await checkUpdateList(changedIds)
    this.emit('list_music_clear', ids, isRemote)
    if (!isRemote) markListsChanged()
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
    if (!isRemote && listId !== LIST_IDS.TEMP) markListsChanged()
  }
}

type EventMethods = Omit<EventType, keyof Event>
declare class EventType extends ListEvent {
  on<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
  off<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
}

type ListEventTypes = Omit<EventType, keyof Omit<Event, 'on' | 'off'>>

export const createListEventHub = (): ListEventTypes => {
  const hub = new ListEvent()
  const methods = [
    'list_data_overwrite', 'list_create', 'list_remove', 'list_update', 'list_update_position',
    'list_music_overwrite', 'list_music_add', 'list_music_move', 'list_music_remove', 'list_music_update',
    'list_music_clear', 'list_music_update_position',
  ] as const
  for (const method of methods) {
    const write = hub[method].bind(hub) as (...args: never[]) => Promise<void>
    Object.defineProperty(hub, method, {
      value: (...args: never[]) => queueListWrite(() => write(...args)),
    })
  }
  return hub
}
