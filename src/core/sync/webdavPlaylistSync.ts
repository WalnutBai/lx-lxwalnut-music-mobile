import { webDAVSyncLog } from '@/core/webdavMusic/logger'
import { LIST_IDS } from '@/config/constant'
import { getStoredListMusics, getStoredUserLists } from '@/utils/data'
import { StorageCorruptionError } from '@/plugins/storage'
import { validateListBackup } from './listBackupCompat'
import {
  buildPlaylistBase,
  mapPlaylistTracks,
  mergePlaylists,
  initialPlaylistBase,
  planPartialPlaylists,
  recoverPlaylistWrite,
  type PlaylistWrite,
  type PlaylistBase,
  type SharedPlaylists,
} from './webdavPlaylistMerge'
import {
  decideSharedDirection, digest, getRecord, localPlaylistBase, objectRecord, readTarget,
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
const readLocal = async (base: PlaylistBase | undefined, cloud?: SharedPlaylists, repairable = (_unit: string) => true) => {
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
    readSongs(LIST_IDS.DEFAULT, !!base?.defaultList.length, repairable('default') ? cloud?.defaultList : undefined),
    readSongs(LIST_IDS.LOVE, !!base?.loveList.length, repairable('love') ? cloud?.loveList : undefined),
    readSongs(LIST_IDS.TEMP),
    Promise.all((directory ?? []).map(async item => ({ ...item, list: await readSongs(item.id, known.has(item.id), repairable('user:' + item.id) ? cloudLists.get(item.id) : undefined) }))),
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
const repairCloudSongs = (body: string, base: PlaylistBase, local: SharedPlaylists, repairable: (unit: string) => boolean): string | undefined => {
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
      defaultList: songs(data.defaultList, !!base.defaultList.length && repairable('default'), local.defaultList),
      loveList: songs(data.loveList, !!base.loveList.length && repairable('love'), local.loveList),
      userList: directory.map((item: unknown) => objectRecord(item) && typeof item.id === 'string' && !privateListId.test(item.id)
        ? { ...item, list: songs(item.list, known.has(item.id) && repairable('user:' + item.id), localLists.get(item.id)) } : item),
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
  const unresolved = new Set(record.conflicts?.map(row => row.playlistUnit))
  // A mixed snapshot is authoritative for completed units only. Explicit full
  // download may still recover the known local damage from the chosen cloud side.
  const repairable = (unit: string) => mode === 'download' ||
    !(record.local !== record.remote && (!unresolved.size || unresolved.has(undefined))) &&
    !unresolved.has(unit) && !settledBase?.initialUnits?.includes(unit)
  let cloud: PlaylistEnvelope | undefined
  if (original.kind === 'present') {
    try {
      cloud = parse(original.body)
    } catch (error) {
      if (!settledBase || mode !== 'sync') throw error
      const local = project(await global.list_event.readWebDAVLists(read))
      const body = repairCloudSongs(original.body, settledBase, local, repairable)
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
    ? await global.list_event.repairWebDAVListMusics(() => readLocal(localBase, R, repairable), current)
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
  const makeFence = (local: string, remote: string, previous: typeof record) =>
    digest([local, remote, previous.base, previous.pending, previous.applied, previous.applying])
  const fence = makeFence(LHash, RHash, record)
  let nextLocal: SharedPlaylists | undefined
  let nextRemote: SharedPlaylists | undefined
  let partial: ReturnType<typeof planPartialPlaylists>['partial']
  let rows: WebDAVConflictRow[] = []
  let recognizedWrite: PlaylistWrite | undefined
  const setMerged = (merged: SharedPlaylists | undefined) => {
    nextLocal = nextRemote = merged
    partial = undefined
    rows = []
  }
  const setPlan = (base: PlaylistBase, result: ReturnType<typeof mergePlaylists>) => {
    const plan = planPartialPlaylists(base, result, L, R!, trackDigest)
    nextLocal = plan.local
    nextRemote = plan.remote
    partial = plan.partial
    rows = plan.conflicts.map(row => ({ ...row, group: GROUP }))
  }
  const previewWhole = () => {
    nextLocal = nextRemote = undefined
    partial = undefined
    rows = [{
      id: GROUP, group: GROUP, title: '歌单', local: displayListCounts(L),
      remote: R ? displayListCounts(R) : '云端文件不存在（可以用本地重建）',
      remoteMissing: R === undefined,
    }]
  }
  const resultFor = (selected?: ReadonlyMap<string, WebDAVChoice>) => {
    if (record.pending) {
      if (record.applying && !record.applied && LHash !== record.pending.beforeLocal.local &&
          LHash !== (record.pending.partial?.local ?? record.pending.planned).local && LHash !== RHash) {
        previewWhole()
        return
      }
      const result = recoverPlaylistWrite(record.pending, record.applied, L, R, trackDigest, selected)
      if (result.action === 'complete') { setMerged(result.playlists); return }
      if (result.action === 'merge') {
        setPlan(result.mergeBase, result)
        recognizedWrite = result.knownWrite
        return
      }
      if (result.action === 'review') { previewWhole(); return }
    }
    const base = record.base && record.base.local === record.local && record.base.remote === record.remote
      ? record.base : undefined
    // A partially settled common snapshot is not either device's current file.
    // The whole-file direction shortcut would otherwise accept an outstanding conflict.
    const direction = base && R && record.local !== record.remote && LHash !== RHash ? 'conflict'
      : decideSharedDirection(record, !!R, LHash, RHash,
        !L.defaultList.length && !L.loveList.length && !L.userList.length)
    if (direction === 'equal' || direction === 'upload') { setMerged(L); return }
    if (direction === 'download') { setMerged(R); return }
    if (!R) { previewWhole(); return }
    const common = base ?? initialPlaylistBase(L, R)
    setPlan(common, mergePlaylists(common, L, R, trackDigest, selected, { local: LBase, remote: RBase! }))
  }

  if (mode === 'upload') setMerged(L)
  else if (mode === 'download') {
    if (!R) throw new WebDAVSyncFailure('云端未找到歌单备份')
    setMerged(R)
  } else {
    resultFor()
    if (mode === 'resolve') {
      const groups = new Map<string, WebDAVConflictRow[]>()
      for (const row of rows) {
        const key = row.playlistUnit ?? GROUP
        const group = groups.get(key)
        if (group) group.push(row)
        else groups.set(key, [row])
      }
      const selected = new Map<string, WebDAVChoice>()
      if (record.fence === fence) for (const group of groups.values()) {
        if (group.every(row => (choices[row.id] === 'local' && !row.localMissing) ||
          (choices[row.id] === 'remote' && !row.remoteMissing))) {
          for (const row of group) selected.set(row.id, choices[row.id])
        }
      }
      if (!selected.size) {
        await saveRecord(target, { ...record, conflicts: rows, fence })
        throw abortChanged()
      }
      if (selected.has(GROUP)) setMerged(selected.get(GROUP) === 'local' ? L : R)
      else resultFor(selected)
    }
  }
  if (mode === 'inspect' || !nextLocal || !nextRemote) {
    await saveRecord(target, { ...record, conflicts: rows, fence })
    return rows
  }

  const nextLocalBase = nextLocal === L ? LBase : nextLocal === R ? RBase! : snapshot(nextLocal)
  const nextRemoteBase = nextRemote === nextLocal ? nextLocalBase : nextRemote === R ? RBase! : nextRemote === L ? LBase : snapshot(nextRemote)
  const nextLocalHash = nextLocalBase.local
  const nextRemoteHash = nextRemoteBase.remote
  const nextBase = partial ? { ...partial.base, local: nextLocalHash, remote: nextRemoteHash } : nextLocalBase
  const partialWrite = partial && { ...partial, base: nextBase, local: nextLocalBase }
  const upload = (original.kind === 'missing' && mode !== 'download') || (mode !== 'download' && nextRemoteHash !== RHash)
  const restore = nextLocalHash !== LHash
  webDAVSyncLog.info(`event=sync_plan status=planned domain=lists mode=${mode} upload=${upload} restore=${restore} recovering=${!!record.pending}`)
  let pending = record.pending
  if (upload) {
    const ancestor = recognizedWrite ?? (pending && (pending.retry ?? (pending.confirmed || RHash !== pending.beforeRemote ? pending : undefined)))
    const cleanAncestor = ancestor && {
      id: ancestor.id, beforeLocal: ancestor.beforeLocal, beforeRemote: ancestor.beforeRemote,
      beforeRemoteMissing: ancestor.beforeRemoteMissing, planned: ancestor.planned, confirmed: ancestor.confirmed,
      ...(ancestor.partial ? { partial: ancestor.partial } : {}),
    }
    pending = {
      id: digest([target.key, fence, nextLocalHash, nextRemoteHash, Date.now()]), beforeLocal: LBase,
      beforeRemote: RHash, beforeRemoteMissing: original.kind === 'missing',
      planned: nextRemoteBase, confirmed: false, retry: cleanAncestor, partial: partialWrite,
    }
    await saveRecord(target, { ...record, pending })
    const body = JSON.stringify({
      ...cloud, version: '2', lastModified: Date.now(),
      data: retainListProperties(nextRemote, cloud?.data, false),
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
    const appliedId = pending?.id ?? digest([target.key, fence, nextLocalHash, nextRemoteHash, Date.now()])
    const appliedBase = nextLocalBase
    const applyingWrite = upload && pending ? pending : {
      id: appliedId, beforeLocal: LBase, beforeRemote: RHash,
      beforeRemoteMissing: original.kind === 'missing', planned: nextRemoteBase, confirmed: true, partial: partialWrite,
    }
    await saveRecord(target, { ...record, pending: applyingWrite, applied: undefined, applying: true })
    const selectedLists = nextLocal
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
  const playlistHash = partial ? undefined : nextLocal === L ? localHash : nextLocal === R ? remoteHash : hashLists(nextLocal)
  const completed = { local: nextLocalHash, remote: nextRemoteHash, base: nextBase, playlistHash }
  await saveRecord(target, rows.length ? { ...completed, conflicts: rows, fence: makeFence(nextLocalHash, nextRemoteHash, completed) } : completed)
  return rows
}
