import { addListMusics, createList, overwriteListMusics } from '@/core/list'
import listState from '@/store/list/state'
import { getSourceListIdentity } from '@/core/syncSourceList'
import { confirmDialog, toast } from '@/utils/tools'
import { log } from '@/utils/log'

/**
 * 本地收藏专辑时写入的 `sourceListId`。
 *
 * ⚠️ 必须带 `album_` 前缀：专辑 id 与歌单 id 在同一平台的 id 空间可能重叠（网易/QQ 都是数字），
 * 不区分的话「专辑是否已收藏」会误命中同 id 的歌单。加前缀后 `getSourceListIdentity` 会原样保留，
 * 「歌单收藏」与「专辑收藏」两条链路的标识天然隔离。
 */
const getAlbumSourceListId = (albumId: string | number) => `album_${albumId}`

/**
 * 在「我的列表」里找出这张专辑对应的本地列表（没收藏过则为 undefined）。
 * 与歌单侧 `SonglistDetail/listAction.ts` 的 `findCollectedList` 同一套归一化口径，
 * 只是标识串换成 `album_xxx`。
 */
export const findCollectedAlbum = (albumId: string | number, source: LX.OnlineSource) => {
  const identity = getSourceListIdentity(source, getAlbumSourceListId(albumId))
  return listState.userList.find(
    (l) =>
      l.source === source && getSourceListIdentity(source, l.sourceListId || '') === identity
  )
}

/**
 * 把专辑收藏到本地「我的列表」。
 *
 * 只有**平台不支持在线收藏专辑**时才走这里（目前是酷狗；网易/QQ 走各自的在线收藏接口）。
 * 语义与「收藏歌单」保持一致：已经收藏过 → 先问「是否更新」，确认后整表覆盖；首次 → 建列表 + 落库。
 *
 * ⚠️ 专辑歌曲是**一次接口返回的全量列表**（不像歌单要按 30 首一页串行拉），
 * 所以不存在「分批边拉边落库」的问题，一次写入即可 —— 别照搬歌单那套分批逻辑。
 *
 * ⚠️ `origin` 必须写 'created'，**不能**写 'collected'：
 * 「我的列表」里 origin==='collected' 且带 `source` 的条目会被当成**在线歌单**处理
 * （`Home/Views/Mylist/MusicList/index.tsx` 的 `isCollected` → 去调歌单详情接口取封面/简介、显示「更新」按钮），
 * 而专辑的 sourceListId 是 `album_xxx`，走歌单接口必然失败（表现为「打开列表一直在加载 / 没有歌曲」）。
 * 保留 `source` + `sourceListId` 只是为了让「已收藏」能被认出来，不参与歌单同步。
 */
export const handleCollectAlbum = async ({
  albumId,
  source,
  name,
  list,
}: {
  albumId: string | number
  source: LX.OnlineSource
  name: string
  list: LX.Music.MusicInfoOnline[]
}) => {
  if (!list.length) {
    toast(global.i18n.t('collect_failed'))
    return
  }

  const existing = findCollectedAlbum(albumId, source)
  if (existing) {
    const confirm = await confirmDialog({
      message: global.i18n.t('duplicate_list_tip', { name: existing.name }),
      cancelButtonText: global.i18n.t('list_import_part_button_cancel'),
      confirmButtonText: global.i18n.t('confirm_button_text'),
    })
    if (!confirm) return
    try {
      // 专辑是全量列表，更新 = 整表覆盖
      await overwriteListMusics(existing.id, list)
      toast(global.i18n.t('list_update_success', { name: existing.name }))
    } catch (err: unknown) {
      log.error('[专辑更新失败]', {
        listId: existing.id,
        source,
        albumId,
        error: err instanceof Error ? (err.stack ?? err.message) : String(err),
      })
      toast(global.i18n.t('list_update_error', { name: existing.name }))
    }
    return
  }

  const newListId = `${source}_album_${albumId}`
  try {
    await createList({
      name,
      id: newListId,
      list: [],
      source,
      sourceListId: getAlbumSourceListId(albumId),
      origin: 'created',
    })
    await addListMusics(newListId, list, 'bottom')
    toast(global.i18n.t('collect_success'))
    log.info('[专辑收藏] 完成', { newListId, source, albumId, total: list.length })
  } catch (err: unknown) {
    log.error('[专辑收藏失败]', {
      newListId,
      source,
      albumId,
      name,
      error: err instanceof Error ? (err.stack ?? err.message) : String(err),
    })
    toast(global.i18n.t('collect_failed'))
  }
}
