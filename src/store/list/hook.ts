import { useEffect, useState } from 'react'
import state, { type InitState } from './state'
import { getListMusics } from '@/core/list'
import { LIST_IDS } from '@/config/constant'

export const useMyList = () => {
  const [lists, setList] = useState(state.allList)
  lists[0].name = global.i18n.t('list_name_default')
  lists[1].name = global.i18n.t('list_name_love')

  useEffect(() => {
    const handleConfigUpdate = (keys: Array<keyof LX.AppSetting>) => {
      if (!keys.includes('common.langId')) return
      setList((lists) => {
        lists[0].name = global.i18n.t('list_name_default')
        lists[1].name = global.i18n.t('list_name_love')
        return [...lists]
      })
    }
    global.state_event.on('mylistUpdated', setList)
    global.state_event.on('configUpdated', handleConfigUpdate)
    return () => {
      global.state_event.off('mylistUpdated', setList)
      global.state_event.off('configUpdated', handleConfigUpdate)
    }
  }, [])

  return lists
}

export const useActiveListId = () => {
  const [id, setId] = useState(state.activeListId)

  useEffect(() => {
    global.state_event.on('mylistToggled', setId)
    return () => {
      global.state_event.off('mylistToggled', setId)
    }
  }, [])

  return id
}

/**
 * 「我的收藏」（`LIST_IDS.LOVE`）里所有歌曲 id 的集合 —— 给本地域做「红心筛选」用。
 *
 * 为什么不是现成的：`store/list/state.ts` 只存列表**元数据**（id/name），歌曲内容在
 * `utils/listManage.ts` 的 `allMusicList` 内存缓存里，落盘键是 `@list__<id>`。
 * 所以「某歌是否已收藏」在当前代码里只能 `await getListMusics(LIST_IDS.LOVE)` 后自己建集合。
 *
 * 用法边界（写给消费方）：
 * - 这是一次性装载 + `mylistUpdated` 时重算，**不是逐首响应式**；筛选是用户点一下时算一次，够用。
 * - 本地曲目的 id 就是文件路径（`screens/Home/Views/LocalMusic/scan.ts:111-125` 的 `id: path`），
 *   所以直接 `keys.has(localSong.id)` 即可。
 * - ⚠️ `mylistUpdated` 是列表**元数据**变更事件；若将来发现「加歌后集合不刷新」，
 *   说明要在 `utils/listManage.ts` 的增删路径上补一次事件，**别在用户界面里轮询**。
 */
export const useLoveListKeys = (): Set<string> => {
  const [keys, setKeys] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    let alive = true
    const reload = () => {
      void getListMusics(LIST_IDS.LOVE)
        .then((list) => {
          if (!alive) return
          setKeys(new Set(list.map((item) => item.id)))
        })
        .catch(() => {
          /* 读取失败保持上一次的集合，不清空 —— 清空会让筛选结果瞬间变空 */
        })
    }
    reload()
    global.state_event.on('mylistUpdated', reload)
    return () => {
      alive = false
      global.state_event.off('mylistUpdated', reload)
    }
  }, [])

  return keys
}

export const useMusicList = () => {
  const [list, setList] = useState<LX.List.ListMusics>([])

  useEffect(() => {
    const handleToggle = (activeListId: string) => {
      void getListMusics(activeListId).then((list) => {
        setList([...list])
      })
    }
    const handleChange = (ids: string[]) => {
      if (!ids.includes(state.activeListId)) return
      void getListMusics(state.activeListId).then((list) => {
        setList([...list])
      })
    }
    global.state_event.on('mylistToggled', handleToggle)
    global.app_event.on('myListMusicUpdate', handleChange)

    handleToggle(state.activeListId)

    return () => {
      global.state_event.off('mylistToggled', handleToggle)
      global.app_event.off('myListMusicUpdate', handleChange)
    }
  }, [])

  return list
}

export const useMusicExistsList = (list: LX.List.MyListInfo, musicInfo: LX.Music.MusicInfo) => {
  const [isExists, setExists] = useState(false)

  useEffect(() => {
    void getListMusics(list.id).then((musics) => {
      setExists(musics.some((s) => s.id == musicInfo.id))
    })
  }, [list.id, musicInfo.id])

  return isExists
}

export const useListFetching = (listId: string) => {
  const [fetching, setFetching] = useState(!!state.fetchingListStatus[listId])

  useEffect(() => {
    let prevStatus = state.fetchingListStatus[listId]
    const handleUpdate = (status: InitState['fetchingListStatus']) => {
      let currentStatus = status[listId]
      if (currentStatus == null || prevStatus == status[listId]) return
      setFetching((prevStatus = currentStatus))
    }
    global.state_event.on('fetchingListStatusUpdated', handleUpdate)
    return () => {
      global.state_event.off('fetchingListStatusUpdated', handleUpdate)
    }
  }, [listId])

  return fetching
}
