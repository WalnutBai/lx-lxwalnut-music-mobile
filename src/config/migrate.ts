import { filterMusicList, toNewMusicInfo } from '@/utils'
import { LIST_IDS, storageDataPrefix, storageDataPrefixOld } from '@/config/constant'
import { getAllKeys, getData, getDataMultiple, removeData, saveData } from '@/plugins/storage'
import {
  allMusicList,
  getListMusics,
  listDataOverwrite,
  userLists,
  setMusicList,
} from '@/utils/listManage'
import { saveListMusics, saveUserList } from '@/utils/data'

interface OldUserListInfo {
  name: string
  id: string
  source?: LX.OnlineSource
  sourceListId?: string
  locationUpdateTime?: number
  origin?: LX.List.UserListInfo['origin']
  list: any[]
}

/* export const migrateListData = async() => {
  let playList = await parseDataFile<{ defaultList?: { list: any[] }, loveList?: { list: any[] }, tempList?: { list: any[] }, userList?: OldUserListInfo[] }>('playList.json')
  let listDataAll: LX.List.ListDataFull = {
    defaultList: [],
    loveList: [],
    userList: [],
    tempList: [],
  }
  let isRequiredSave = false
  if (playList) {
    if (playList.defaultList) listDataAll.defaultList = filterMusicList(playList.defaultList.list.map(m => toNewMusicInfo(m)))
    if (playList.loveList) listDataAll.loveList = filterMusicList(playList.loveList.list.map(m => toNewMusicInfo(m)))
    if (playList.tempList) listDataAll.tempList = filterMusicList(playList.tempList.list.map(m => toNewMusicInfo(m)))
    if (playList.userList) {
      listDataAll.userList = playList.userList.map(l => {
        return {
          ...l,
          locationUpdateTime: l.locationUpdateTime ?? null,
          list: filterMusicList(l.list.map(m => toNewMusicInfo(m))),
        }
      })
    }
    isRequiredSave = true
  } else {
    const config = await parseDataFile<{ list?: { defaultList?: any[], loveList?: any[] } }>('config.json')
    if (config?.list) {
      const list = config.list
      if (list.defaultList) listDataAll.defaultList = filterMusicList(list.defaultList.map(m => toNewMusicInfo(m)))
      if (list.loveList) listDataAll.loveList = filterMusicList(list.loveList.map(m => toNewMusicInfo(m)))
      isRequiredSave = true
    }
  }
  if (isRequiredSave) await global.lx.worker.dbService.listDataOverwrite(listDataAll)

  const lyricData = await parseDataFile<Record<string, LX.Music.LyricInfo>>('lyrics_edited.json')
  if (lyricData) {
    for await (const [id, info] of Object.entries(lyricData)) {
      await global.lx.worker.dbService.editedLyricAdd(id, info)
    }
  }
}
 */
const getAllListData = async (): Promise<{
  defaultList?: { list: any[] }
  loveList?: { list: any[] }
  tempList?: { list: any[] }
  userList?: OldUserListInfo[]
}> => {
  const defaultListKey = storageDataPrefixOld.list + 'default'
  const loveListKey = storageDataPrefixOld.list + 'love'
  let defaultList
  let loveList
  let userList = []
  let keys = await getAllKeys()
  const listKeys: string[] = []
  for (const key of keys) {
    if (key.startsWith(storageDataPrefixOld.list)) {
      listKeys.push(key)
    }
  }
  const listData = (await getDataMultiple(listKeys)) as Array<[string, any]>
  for (const [key, value] of listData) {
    switch (key) {
      case defaultListKey:
        defaultList = value
        break
      case loveListKey:
        loveList = value
        break
      default:
        userList.push(value)
        break
    }
  }

  const listSort: Record<string, number> = (await getData(storageDataPrefixOld.listSort)) ?? {}

  userList.sort((a, b) => {
    if (listSort[a.id] == null) return listSort[b.id] == null ? -1 : 1
    return listSort[b.id] == null ? 1 : listSort[a.id] - listSort[b.id]
  })
  userList.forEach((list, index) => {
    if (listSort[list.id] == null) {
      listSort[list.id] = index
      delete list.location
    }
  })

  return {
    defaultList,
    loveList,
    userList,
  }
}

export const migrateListData = async () => {
  const playList = await getAllListData()
  let listDataAll: LX.List.ListDataFull = {
    defaultList: [],
    loveList: [],
    userList: [],
    tempList: [],
  }
  if (playList.defaultList)
    listDataAll.defaultList = filterMusicList(
      playList.defaultList.list.map((m) => toNewMusicInfo(m))
    )
  if (playList.loveList)
    listDataAll.loveList = filterMusicList(playList.loveList.list.map((m) => toNewMusicInfo(m)))
  if (playList.userList) {
    listDataAll.userList = playList.userList.map((l) => {
      return {
        ...l,
        locationUpdateTime: l.locationUpdateTime ?? null,
        list: filterMusicList(l.list.map((m) => toNewMusicInfo(m))),
      }
    })
  }
  listDataOverwrite(listDataAll)
  await saveUserList(userLists)
  const allListIds = [LIST_IDS.DEFAULT, LIST_IDS.LOVE, ...userLists.map((l) => l.id)]
  await saveListMusics([
    ...allListIds.map((id) => ({ id, musics: allMusicList.get(id) as LX.List.ListMusics })),
  ])
  await removeData(storageDataPrefixOld.listSort)

  const listPosition = await getData(storageDataPrefixOld.listPosition)
  if (listPosition != null) {
    await saveData(storageDataPrefix.listScrollPosition, listPosition)
    await removeData(storageDataPrefixOld.listPosition)
  }
}

const timeStr2Intv = (timeStr: string) => {
  let intvArr = timeStr.split(':')
  let intv = 0
  let unit = 1
  while (intvArr.length) {
    intv += parseInt(intvArr.pop()!) * unit
    unit *= 60
  }
  return intv
}
const migratePlayInfo = async () => {
  const playInfo = await getData<any>(storageDataPrefixOld.playInfo)
  if (playInfo == null) return
  if (playInfo.list !== undefined) delete playInfo.list
  if (playInfo.maxTime) playInfo.maxTime = timeStr2Intv(playInfo.maxTime as string)
  await saveData(storageDataPrefix.playInfo, playInfo)
}
export const fixCorruptedSourceFields = async () => {
  const MIGRATE_KEY = 'migrate_source_fix_v1'
  if (await getData(MIGRATE_KEY)) return

  const sourceMap: Record<string, LX.OnlineSource> = {
    wy_: 'wy',
    tx_: 'tx',
    kg_: 'kg',
    kw_: 'kw',
    mg_: 'mg',
  }

  let fixedCount = 0
  const changedLists: Array<{ id: string; musics: LX.List.ListMusics }> = []
  let suspectEmpty = 0
  const allListIds = [LIST_IDS.DEFAULT, LIST_IDS.LOVE, ...userLists.map((l) => l.id)]

  for (const listId of allListIds) {
    const list = await getListMusics(listId)
    if (!list.length) {
      if (listId !== LIST_IDS.TEMP) suspectEmpty++
      continue
    }

    let listNeedsUpdate = false
    for (let i = 0; i < list.length; i++) {
      const musicInfo = list[i]
      if (!musicInfo || !musicInfo.id || !('source' in musicInfo)) continue

      for (const [prefix, correctSource] of Object.entries(sourceMap)) {
        if (musicInfo.id.startsWith(prefix) && (musicInfo as any).source !== correctSource) {
          console.log(
            `[APP][data_fix] fixed_source: ${musicInfo.id} (${(musicInfo as any).source} -> ${correctSource})`
          )
          list[i] = { ...musicInfo, source: correctSource } as LX.Music.MusicInfoOnline
          listNeedsUpdate = true
          fixedCount++
          break
        }
      }
    }

    if (listNeedsUpdate) {
      setMusicList(listId, list)
      changedLists.push({ id: listId, musics: list })
    }
  }

  if (fixedCount > 0) {
    console.log(`[APP][data_fix] total_fixed=${fixedCount} songs source field`)
    // An empty fallback from a different list must not become a persisted deletion.
    await saveListMusics(changedLists)
  }

  if (!(fixedCount === 0 && suspectEmpty > 0)) await saveData(MIGRATE_KEY, 1)
}

export const migrateMetaData = async () => {
  await migratePlayInfo()
  await fixCorruptedSourceFields()
}
