import { webDAVSyncLog } from '@/core/webdavMusic/logger'
import { LIST_IDS } from '@/config/constant'
import { getStoredListMusics, getStoredUserLists } from '@/utils/data'
import { StorageCorruptionError } from '@/plugins/storage'
import { validateListBackup } from './listBackupCompat'
import {
  buildPlaylistBase,
  mapPlaylistTracks,
  mergePlaylists,
  mergeInitialPlaylists,
  recoverPlaylistWrite,
  type PlaylistWrite,
  type PlaylistBase,
  type SharedPlaylists,
} from './webdavPlaylistMerge'
import {
  chooseCurrentRows, decideSharedDirection, digest, getRecord, localPlaylistBase, objectRecord, readTarget,
  saveRecord, WebDAVSyncFailure, writeTarget, type SharedTarget, type WebDAVChoice,
  type WebDAVConflictRow, type WebDAVMode, type WebDAVPlaylistSummary,
} from './webdavSharedState'

const privateListId = /^userlist_(?:wy|tx|kg|kw|mg)_sync_.+$/
const publicUserLists = (lists: LX.List.UserListInfoFull[]) =>
  lists.filter(list => !privateListId.test(list.id))
const project = (data: LX.List.ListDataFull): SharedPlaylists => ({
  defaultList: data.defaultList,
  loveList: data.loveList,
  userList: publicUserLists(data.userList),
})
const trackFields = ({ id, name, singer, source, interval, meta }: Partial<LX.Music.MusicInfo>) =>
  ({ id, name, singer, source, interval, meta })
const trackDigest = (value: unknown) => {
  if (!objectRecord(value) || !('meta' in value && 'id' in value && 'singer' in value)) return digest(value)
  return digest(trackFields(value))
}
const snapshot = (data: SharedPlaylists) => {
  const { local: _, remote: __, ...content } = buildPlaylistBase(data, '', '', trackDigest)
  const hash: string = digest(content)
  return { local: hash, remote: hash, ...content }
}
// Keep the per-song baseline for merging, but compare unchanged lists in one pass.
const hashLists = (data: SharedPlaylists) => digest(mapPlaylistTracks(data, trackFields))
const displayListCounts = (x: SharedPlaylists): WebDAVPlaylistSummary => ({
  kind: 'playlists',
  defaultCount: x.defaultList.length,
  loveCount: x.loveList.length,
  userListCount: x.userList.length,
  userTrackCount: x.userList.reduce((sum, item) => sum + item.list.length, 0),
})
const checkDuplicateTracks = (data: SharedPlaylists) => {
  for (const list of [data.defaultList, data.loveList, ...data.userList.map(item => item.list)]) {
    if (new Set(list.map(item => item.id)).size !== list.length) throw new WebDAVSyncFailure('歌单存在重复歌曲 ID')
  }
}
// Read storage directly: the UI may already have cached an empty fallback for damaged data.
const readLocal = async (base: PlaylistBase | undefined, cloud?: SharedPlaylists) => {
  const directory = await getStoredUserLists(true)
  if (directory == null && base?.userList.length) throw new WebDAVSyncFailure('本地歌单目录缺失')
  const known = new Set(base?.userList.filter(item => item.list.length).map(item => item.id))
  const repairs: Array<{ id: string; musics: LX.List.ListMusics }> = []
  const readSongs = async (id: string, hadTracks = false, counterpart?: LX.List.ListMusics) => {
    let songs: LX.List.ListMusics | null
    try {
      songs = await getStoredListMusics(id, true)
    } catch (error) {
      if (!(error instanceof StorageCorruptionError) || !hadTracks || !counterpart?.length) throw error
      songs = null
    }
    if (songs == null && hadTracks || songs != null && !Array.isArray(songs)) {
      if (!hadTracks || !counterpart?.length) throw new WebDAVSyncFailure('本地歌单歌曲数据无效或缺失')
      repairs.push({ id, musics: counterpart })
      return counterpart
    }
    return songs ?? []
  }
  const cloudLists = new Map(cloud?.userList.map(item => [item.id, item.list]))
  const [defaultList, loveList, tempList, userList] = await Promise.all([
    readSongs(LIST_IDS.DEFAULT, !!base?.defaultList.length, cloud?.defaultList),
    readSongs(LIST_IDS.LOVE, !!base?.loveList.length, cloud?.loveList),
    readSongs(LIST_IDS.TEMP),
    Promise.all((directory ?? []).map(async item => ({ ...item, list: await readSongs(item.id, known.has(item.id), cloudLists.get(item.id)) }))),
  ])
  const data = validateListBackup({ defaultList, loveList, tempList, userList })
  checkDuplicateTracks(project(data))
  return { data, repairs }
}
type PlaylistEnvelope = Record<string, unknown> & { data: LX.List.ListDataFull }
const parse = (body: string): PlaylistEnvelope => {
  const value: unknown = JSON.parse(body)
  if (!objectRecord(value) || !objectRecord(value.data)) throw new WebDAVSyncFailure('歌单备份格式无效')
  const { data, ...header } = value
  if (value.version !== '2' && value.version !== undefined) throw new WebDAVSyncFailure('歌单备份版本不受支持')
  const list = validateListBackup(data)
  checkDuplicateTracks(project(list))
  return { ...header, data: list }
}

// A missing/malformed song array is recoverable only when the known matching list
// still exists locally. A valid empty array is an intentional clear, not damage.
const repairCloudSongs = (body: string, base: PlaylistBase, local: SharedPlaylists): string | undefined => {
  const value: unknown = JSON.parse(body)
  if (!objectRecord(value) || !objectRecord(value.data) || !Array.isArray(value.data.userList)) return
  const data = value.data
  const directory = data.userList as unknown[]
  let repaired = false
  const songs = (raw: unknown, hadTracks: boolean, counterpart?: LX.List.ListMusics) => {
    if (Array.isArray(raw) || !hadTracks || !counterpart?.length) return raw
    repaired = true
    return counterpart
  }
  const localLists = new Map(local.userList.map(item => [item.id, item.list]))
  const known = new Set(base.userList.filter(item => item.list.length).map(item => item.id))
  const next = {
    ...value,
    lastModified: Date.now(),
    data: {
      ...data,
      defaultList: songs(data.defaultList, !!base.defaultList.length, local.defaultList),
      loveList: songs(data.loveList, !!base.loveList.length, local.loveList),
      userList: directory.map((item: unknown) => objectRecord(item) && typeof item.id === 'string' && !privateListId.test(item.id)
        ? { ...item, list: songs(item.list, known.has(item.id), localLists.get(item.id)) } : item),
    },
  }
  if (!repaired) return
  const result = JSON.stringify(next)
  parse(result)
  return result
}

const retainTrackProperties = (list: LX.Music.MusicInfo[], previous?: LX.Music.MusicInfo[]) => {
  const originals = new Map(previous?.map(item => [item.id, item]))
  return list.map(item => ({ ...originals.get(item.id), ...item }))
}
const retainListProperties = (shared: SharedPlaylists, previous?: LX.List.ListDataFull, keepPrivate = true) => {
  const originals = new Map(previous?.userList.map(list => [list.id, list]))
  return {
    ...previous,
    defaultList: retainTrackProperties(shared.defaultList, previous?.defaultList),
    loveList: retainTrackProperties(shared.loveList, previous?.loveList),
    userList: [
      ...shared.userList.map(list => {
        const original = originals.get(list.id)
        return { ...original, ...list, source: list.source, sourceListId: list.sourceListId, list: retainTrackProperties(list.list, original?.list) }
      }),
      ...(keepPrivate ? previous?.userList.filter(list => privateListId.test(list.id)) ?? [] : []),
    ],
    tempList: previous?.tempList ?? [],
  }
}

type PlaylistOptions = {
  target: SharedTarget
  mode: WebDAVMode
  choices: Readonly<Record<string, WebDAVChoice>>
  isCurrent: () => boolean
  getRevision: () => number
}
const abortChanged = () => new WebDAVSyncFailure('歌单已变化，请重新查看')
const GROUP = 'lists'

export const syncSharedPlaylists = async ({
  target, mode, choices, isCurrent, getRevision,
}: PlaylistOptions): Promise<WebDAVConflictRow[]> => {
  const record = await getRecord(target)
  let original = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  if (!isCurrent()) throw abortChanged()
  const revision = getRevision()
  const current = () => isCurrent() && revision === getRevision()
  const localBase = localPlaylistBase(record)
  const read = async () => (await readLocal(localBase)).data
  const settledBase = record.base && record.base.local === record.local && record.base.remote === record.remote &&
    !record.pending && !record.applying && !record.applied ? record.base : undefined
  let cloud: PlaylistEnvelope | undefined
  if (original.kind === 'present') {
    try {
      cloud = parse(original.body)
    } catch (error) {
      if (!settledBase || mode !== 'sync') throw error
      const local = project(await global.list_event.readWebDAVLists(read))
      const body = repairCloudSongs(original.body, settledBase, local)
      if (!body) throw error
      const hash = hashLists(local)
      const written = await writeTarget(target, body, original, async () =>
        current() && hashLists(project(await global.list_event.readWebDAVLists(read))) === hash && current())
      if (written !== 'written') throw new WebDAVSyncFailure('云端歌单已变化或缺少写入版本，未修复')
      if (!current()) throw abortChanged()
      // Compare the repaired cloud file as a normal sync; don't fabricate a pending receipt.
      original = await readTarget(target, true)
      if (original.kind !== 'present' || !current()) throw abortChanged()
      cloud = parse(original.body)
    }
  }
  const R = cloud ? project(cloud.data) : undefined
  const mayRepair = R && settledBase &&
    (mode === 'sync' || mode === 'download' || mode === 'resolve' && Object.values(choices).includes('remote'))
  const { data: local, repaired } = mayRepair
    ? await global.list_event.repairWebDAVListMusics(() => readLocal(localBase, R), current)
    : { data: await global.list_event.readWebDAVLists(read), repaired: false }
  if (!current()) throw abortChanged()
  if (repaired && mode === 'resolve') mode = 'inspect'
  const L = project(local)
  const localHash = hashLists(L)
  const remoteHash = R && hashLists(R)
  const identical = localHash === remoteHash
  if (identical && original.kind === 'present' && !record.pending && !record.applying && !record.applied &&
      !record.conflicts?.length && record.base && record.local === record.remote &&
      record.base.local === record.local && record.base.remote === record.remote &&
      mode !== 'resolve' && mode !== 'upload' && mode !== 'download' &&
      record.playlistHash === localHash) return []

  const LBase = snapshot(L)
  const LHash = LBase.local
  let latestLocal = local
  const sameLocal = async (inQueue = false) => {
    if (!current()) return false
    latestLocal = inQueue ? await read() : await global.list_event.readWebDAVLists(read)
    return current() && hashLists(project(latestLocal)) === localHash
  }
  const RBase = identical ? LBase : R ? snapshot(R) : undefined
  const RHash = RBase?.remote ?? ''
  const fence = digest([LHash, RHash, record.base, record.pending, record.applied, record.applying])
  let merged: SharedPlaylists | undefined
  let rows: WebDAVConflictRow[] = []
  let recognizedWrite: PlaylistWrite | undefined
  const previewWhole = () => {
    rows = [{
      id: GROUP, group: GROUP, title: '歌单', local: displayListCounts(L),
      remote: R ? displayListCounts(R) : '云端文件不存在（可以用本地重建）',
      remoteMissing: R === undefined,
    }]
  }
  const resultFor = (selected?: ReadonlyMap<string, WebDAVChoice>) => {
    if (record.pending) {
      if (record.applying && !record.applied && LHash !== record.pending.beforeLocal.local &&
          LHash !== record.pending.planned.local && LHash !== RHash) {
        previewWhole()
        return
      }
      const result = recoverPlaylistWrite(record.pending, record.applied, L, R, trackDigest, selected)
      if (result.action === 'complete') { merged = result.playlists; return }
      if (result.action === 'merge') {
        rows = result.conflicts.map(row => ({ ...row, group: GROUP }))
        if (!rows.length) merged = result.playlists
        recognizedWrite = result.knownWrite
        return
      }
      if (result.action === 'review') { previewWhole(); return }
    }
    const direction = decideSharedDirection(record, !!R, LHash, RHash,
      !L.defaultList.length && !L.loveList.length && !L.userList.length)
    if (direction === 'equal' || direction === 'upload') { merged = L; return }
    if (direction === 'download') { merged = R; return }
    const base = record.base
    if (!R) { previewWhole(); return }
    const prepared = { local: LBase, remote: RBase! }
    const result = base && base.local === record.local && base.remote === record.remote
      ? mergePlaylists(base, L, R, trackDigest, selected, prepared)
      : mergeInitialPlaylists(L, R, trackDigest, prepared, selected)
    rows = result.conflicts.map(row => ({ ...row, group: GROUP }))
    if (!rows.length) merged = result.playlists
  }

  if (mode === 'upload') merged = L
  else if (mode === 'download') {
    if (!R) throw new WebDAVSyncFailure('云端未找到歌单备份')
    merged = R
  } else {
    resultFor()
    if (mode === 'resolve') {
      const selected = chooseCurrentRows(rows, GROUP, choices, record, fence)
      if (!selected) {
        await saveRecord(target, { ...record, conflicts: rows, fence })
        throw abortChanged()
      }
      if (selected.has(GROUP)) {
        merged = selected.get(GROUP) === 'local' ? L : R
        rows = []
      } else resultFor(selected)
    }
  }
  if (rows.length || mode === 'inspect') {
    await saveRecord(target, { ...record, conflicts: rows, fence })
    return rows
  }
  if (!merged) throw abortChanged()

  const nextBase = merged === L ? LBase : merged === R ? RBase! : snapshot(merged)
  const nextHash = nextBase.local
  const upload = (original.kind === 'missing' && mode !== 'download') || (mode !== 'download' && nextHash !== RHash)
  const restore = nextHash !== LHash
  webDAVSyncLog.info(`event=sync_plan status=planned domain=lists mode=${mode} upload=${upload} restore=${restore} recovering=${!!record.pending}`)
  let pending = record.pending
  if (upload) {
    const ancestor = recognizedWrite ?? (pending && (pending.retry ?? (pending.confirmed || RHash !== pending.beforeRemote ? pending : undefined)))
    const cleanAncestor = ancestor && {
      id: ancestor.id, beforeLocal: ancestor.beforeLocal, beforeRemote: ancestor.beforeRemote,
      beforeRemoteMissing: ancestor.beforeRemoteMissing, planned: ancestor.planned, confirmed: ancestor.confirmed,
    }
    pending = {
      id: digest([target.key, fence, nextHash, Date.now()]), beforeLocal: LBase,
      beforeRemote: RHash, beforeRemoteMissing: original.kind === 'missing',
      planned: nextBase, confirmed: false, retry: cleanAncestor,
    }
    await saveRecord(target, { ...record, pending })
    const body = JSON.stringify({
      ...cloud, version: '2', lastModified: Date.now(),
      data: retainListProperties(merged, cloud?.data, false),
    })
    const written = await writeTarget(target, body, original, sameLocal, mode === 'upload')
    if (written !== 'written') {
      await saveRecord(target, record)
      if (written === 'precondition_failed' && isCurrent()) {
        await syncSharedPlaylists({ target, mode: 'inspect', choices: {}, isCurrent, getRevision })
      }
      throw new WebDAVSyncFailure(written === 'missing_validator' ? '云端没有可用的写入版本，未覆盖' : '云端歌单已变化，请重新同步')
    }
    pending = { ...pending, confirmed: true, retry: undefined }
    await saveRecord(target, { ...record, pending })
  }
  // Restores re-read local data inside the list write queue.
  if (restore ? !current() : !await sameLocal()) {
    throw upload ? new WebDAVSyncFailure('云端已更新，本地歌单已变化，稍后继续同步') : abortChanged()
  }
  if (restore) {
    const appliedId = pending?.id ?? digest([target.key, fence, nextHash, Date.now()])
    const appliedBase = nextBase
    const applyingWrite = pending?.planned.local === nextHash ? pending : {
      id: appliedId, beforeLocal: LBase, beforeRemote: RHash,
      beforeRemoteMissing: original.kind === 'missing', planned: appliedBase, confirmed: true,
    }
    await saveRecord(target, { ...record, pending: applyingWrite, applied: undefined, applying: true })
    const selectedLists = merged
    const applied = await global.list_event.applyWebDAVLists(async () => {
      if (!await sameLocal(true)) return
      return { incoming: retainListProperties(selectedLists, latestLocal), previous: latestLocal }
    })
    if (!applied) {
      await saveRecord(target, { ...record, pending, applying: false })
      throw abortChanged()
    }
    if (!current()) {
      await saveRecord(target, {
        ...record, pending: applyingWrite, applying: false, applied: { id: applyingWrite.id, base: appliedBase },
      })
      throw new WebDAVSyncFailure('歌单已恢复，本地又有修改，稍后继续同步')
    }
  }
  const playlistHash = merged === L ? localHash : merged === R ? remoteHash : hashLists(merged)
  await saveRecord(target, { local: nextHash, remote: nextHash, base: nextBase, playlistHash })
  return []
}
