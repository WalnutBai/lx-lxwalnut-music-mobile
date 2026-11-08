import { useRef, useImperativeHandle, forwardRef, useState } from 'react'
import { useI18n } from '@/lang'
import Menu, { type Menus, type MenuType, type Position } from '@/components/common/Menu'
import { LIST_IDS } from '@/config/constant'
import musicSdk from '@/utils/musicSdk'

import listState from '@/store/list/state'
import { isCollectedListInfo } from '@/screens/Home/Views/Mylist/listCategory'
import { getListMusics } from '@/core/list'
import { getPicPath } from '@/core/music'
export interface SelectInfo {
  listInfo: LX.List.MyListInfo
  index: number
  cover?: string
}
const initSelectInfo = {}

export interface ListMenuProps {
  onNew: (position: number) => void
  onRename: (listInfo: LX.List.UserListInfo) => void
  onSort: (listInfo: LX.List.MyListInfo) => void
  onDuplicateMusic: (listInfo: LX.List.MyListInfo) => void
  onImport?: (listInfo: LX.List.MyListInfo, index: number) => void
  onExport: (listInfo: LX.List.MyListInfo, index: number) => void
  onSync: (listInfo: LX.List.UserListInfo) => void
  onSelectLocalFile: (listInfo: LX.List.MyListInfo, index: number) => void
  onRemove: (listInfo: LX.List.UserListInfo) => void
}
export interface ListMenuType {
  show: (selectInfo: SelectInfo, position: Position) => void
}

export type { Position }

export default forwardRef<ListMenuType, ListMenuProps>(
  (
    { onNew, onRename, onSort, onDuplicateMusic, onExport, onSync, onSelectLocalFile, onRemove },
    ref
  ) => {
    const t = useI18n()
    const menuRef = useRef<MenuType>(null)
    const selectInfoRef = useRef<SelectInfo>(initSelectInfo as SelectInfo)
    const [menus, setMenus] = useState<Menus>([])
    const [listCover, setListCover] = useState<string | undefined>()
    const [visible, setVisible] = useState(false)

    useImperativeHandle(ref, () => ({
      show(selectInfo, position) {
        selectInfoRef.current = selectInfo
        setListCover(selectInfo.cover || undefined)
        void (async () => {
          const listSongs = await getListMusics(selectInfo.listInfo.id)
          if (selectInfoRef.current.listInfo.id !== selectInfo.listInfo.id) return

          for (const song of listSongs) {
            const cover =
              song.meta?.picUrl || (await getPicPath({ musicInfo: song }).catch(() => ''))
            if (!cover) continue
            if (selectInfoRef.current.listInfo.id === selectInfo.listInfo.id) setListCover(cover)
            return
          }
        })().catch(() => {
          setListCover(undefined)
        })
        handleSetMenu(selectInfo.listInfo)
        if (visible) {
          menuRef.current?.show(position)
        } else {
          setVisible(true)
          requestAnimationFrame(() => {
            menuRef.current?.show(position)
          })
        }
      },
    }))

    const handleSetMenu = (listInfo: LX.List.MyListInfo) => {
      let rename = false
      let sync = false
      let remove = false
      let local_file = !listState.fetchingListStatus[listInfo.id]
      let userList: LX.List.UserListInfo
      /*
        2026-11-05 fix for "deleting a playlist fails": platform playlists (NetEase / QQ /
        KuGou, `source` other than local) are listed in "My" too, but they live **remotely**:
        there is no local list and no local files, so tapping delete only calls
        `removeUserList` for an id that does not exist, which does nothing and reports nothing.
        Platform playlists therefore get no local rename / delete / sync / import actions.
      */
      const source = (listInfo as unknown as { source?: string }).source
      /*
        ⚠️ 2026-11-07 修「收藏歌单的『更新』『移除』是灰的」：
        上一版为了阻止删平台在线歌单失败，写成 `source && source !== 'local'` 就当在线歌单。
        但**本地收藏歌单本身就带 `source`**（`createList({ source, sourceListId, origin:'collected' })`），
        于是它们全部被误判成在线歌单 ⇒ rename / sync / remove 全部灰掉。
        现在用类型守卫（`source` + `sourceListId` 都存在才是收藏歌单）把它们区分开。
      */
      const isCollectedLocal = isCollectedListInfo(listInfo)
      const isOnline = Boolean(source && source !== 'local') && !isCollectedLocal
      switch (listInfo.id) {
        case LIST_IDS.DEFAULT:
        case LIST_IDS.LOVE:
          break
        default:
          userList = listInfo as LX.List.UserListInfo
          if (isOnline) break
          /*
            ⚠️ 2026-11-07 用户：收藏歌单**不能重命名**。
            它是别人在线歌单的本地镜像，名字属于源歌单 —— 本地改个名字既影响不到远端，
            下次「更新」回源时也会被源名字覆盖，纯属假操作。所以只有 remove + sync。
          */
          rename = !isCollectedLocal
          remove = true
          // 收藏歌单：只要有来源就能「更新」（回源拉最新歌曲），榜单来源（board__）也算
          sync = Boolean(
            userList.source &&
              (musicSdk[userList.source]?.songList ||
                /^board__/.test(userList.sourceListId ?? ''))
          )
          break
      }

      setMenus(
        [
          { action: 'new', label: t('list_create') },
          { action: 'rename', disabled: !rename, label: t('list_rename') },
          { action: 'sort', label: t('list_sort') },
          { action: 'duplicateMusic', label: t('lists__duplicate') },
          { action: 'local_file', disabled: !local_file, label: t('list_select_local_file') },
          { action: 'sync', disabled: !sync || !local_file, label: t('list_sync') },
          { action: 'export', label: t('list_export') },
          { action: 'remove', disabled: !remove, label: t('list_remove') },
          /*
            ⚠️ 2026-11-07 用户：收藏歌单**根本没有重命名这回事**（名字属于源歌单），
            直接不显示该项，而不是显示成灰的 —— 灰的还会让人以为点错了。
          */
        ].filter((item) => !(isCollectedLocal && item.action === 'rename'))
      )
    }

    const handleMenuPress = ({ action }: (typeof menus)[number]) => {
      const selectInfo = selectInfoRef.current
      switch (action) {
        case 'new':
          onNew(Math.max(selectInfo.index - 1, 0))
          break
        case 'rename':
          onRename(selectInfo.listInfo as LX.List.UserListInfo)
          break
        case 'sort':
          onSort(selectInfo.listInfo)
          break
        case 'duplicateMusic':
          onDuplicateMusic(selectInfo.listInfo)
          break
        case 'export':
          onExport(selectInfo.listInfo, selectInfo.index)
          break
        case 'sync':
          onSync(selectInfo.listInfo as LX.List.UserListInfo)
          break
        case 'local_file':
          onSelectLocalFile(selectInfo.listInfo, selectInfo.index)
          break
        case 'remove':
          onRemove(selectInfo.listInfo as LX.List.UserListInfo)
          break
        default:
          break
      }
    }

    return visible ? (
      <Menu
        ref={menuRef}
        menus={menus}
        onPress={handleMenuPress}
        presentation="sheet"
        actionSheetInfo={{
          title: selectInfoRef.current.listInfo.name,
          subtitle: global.i18n.t('my_list_title'),
          image: listCover,
        }}
      />
    ) : null
  }
)
