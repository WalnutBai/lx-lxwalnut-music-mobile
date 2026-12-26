import { webDAVSyncLog } from '@/core/webdavMusic/logger'
import { LIST_IDS } from '@/config/constant'
import { getStoredListMusics, getStoredUserLists } from '@/utils/data'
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
const readLocal = async (base: PlaylistBase | undefined): Promise<LX.List.ListDataFull> => {
  const directory = await getStoredUserLists(true)
  if (directory == null && base?.userList.length) throw new WebDAVSyncFailure('本地歌单目录缺失')
  const known = new Set(base?.userList.filter(item => item.list.length).map(item => item.id))
  const readSongs = async (id: string, hadTracks = false) => {
    const songs = await getStoredListMusics(id, true)
    if (songs == null && hadTracks) throw new WebDAVSyncFailure('本地歌单歌曲数据缺失')
    return songs ?? []
  }
  const [defaultList, loveList, tempList, userList] = await Promise.all([
    readSongs(LIST_IDS.DEFAULT, !!base?.defaultList.length),
    readSongs(LIST_IDS.LOVE, !!base?.loveList.length),
    readSongs(LIST_IDS.TEMP),
    Promise.all((directory ?? []).map(async item => ({ ...item, list: await readSongs(item.id, known.has(item.id)) }))),
  ])
  return validateListBackup({ defaultList, loveList, tempList, userList })
}
type PlaylistEnvelope = Record<string, unknown> & { data: LX.List.ListDataFull }
const parse = (body: string, legacy = false): PlaylistEnvelope => {
  const value: unknown = JSON.parse(body)
  if (!objectRecord(value) || !objectRecord(value.data)) throw new WebDAVSyncFailure('歌单备份格式无效')
  const { data, ...header } = value
  if (!legacy && value.version !== '2' && value.version !== undefined) throw new WebDAVSyncFailure('歌单备份版本不受支持')
  const list = validateListBackup(legacy && objectRecord(data.lists) ? data.lists : data)
  checkDuplicateTracks(project(list))
  return { ...header, data: list }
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
  legacy: SharedTarget
  mode: WebDAVMode
  choices: Readonly<Record<string, WebDAVChoice>>
  isCurrent: () => boolean
  getRevision: () => number
  readLegacyBackup?: () => Promise<LX.ConfigFile.AllDataV3['data'] | undefined>
}
const abortChanged = () => new WebDAVSyncFailure('歌单已变化，请重新查看')
const GROUP = 'lists'

export const syncSharedPlaylists = async ({
  target, legacy, mode, choices, isCurrent, getRevision, readLegacyBackup,
}: PlaylistOptions): Promise<WebDAVConflictRow[]> => {
  const record = await getRecord(target)
  const original = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  if (!isCurrent()) throw abortChanged()
  const old = original.kind === 'missing' && !record.remote && !record.pending
    ? await readTarget(legacy, mode === 'resolve') : undefined
  let cloud = original.kind === 'present' ? parse(original.body)
    : old?.kind === 'present' ? parse(old.body, true) : undefined
  if (!cloud && old?.kind === 'missing' && isCurrent()) {
    const data = (await readLegacyBackup?.())?.lists
    if (data !== undefined) {
      const legacyLists = validateListBackup(data)
      checkDuplicateTracks(project(legacyLists))
      cloud = { data: legacyLists }
    }
  }
  const revision = getRevision()
  const current = () => isCurrent() && revision === getRevision()
  const localBase = localPlaylistBase(record)
  const read = () => readLocal(localBase)
  const local = await global.list_event.readWebDAVLists(read)
  if (!current()) throw abortChanged()
  const L = project(local)
  const R = cloud ? project(cloud.data) : undefined
  checkDuplicateTracks(L)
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
        await syncSharedPlaylists({ target, legacy, mode: 'inspect', choices: {}, isCurrent, getRevision, readLegacyBackup })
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
  if (original.kind === 'missing' && mode === 'download') {
    // Explicitly reading a legacy alias must not mark the canonical file as migrated.
    await saveRecord(target, { conflicts: [] })
  } else {
    const playlistHash = merged === L ? localHash : merged === R ? remoteHash : hashLists(merged)
    await saveRecord(target, { local: nextHash, remote: nextHash, base: nextBase, playlistHash })
  }
  return []
}
