export type SharedPlaylists = Pick<LX.List.ListDataFull, 'defaultList' | 'loveList' | 'userList'>
type Playlists = SharedPlaylists
type Playlist = LX.List.UserListInfoFull
type Track = LX.Music.MusicInfo
type Digest = (value: unknown) => string
type Side = 'local' | 'remote'

export interface TrackBase { id: string, digest: string }
interface ListBase {
  id: string
  name: string
  source?: LX.OnlineSource
  sourceListId?: string
  list: TrackBase[]
}
export interface PlaylistBase {
  local: string
  remote: string
  defaultList: TrackBase[]
  loveList: TrackBase[]
  userList: ListBase[]
}

export interface PlaylistConflict {
  id: string
  kind: 'playlist' | 'name' | 'source' | 'track' | 'order'
  title: string
  local: string
  remote: string
}

const byId = <T extends { id: string }>(items: readonly T[]) => new Map(items.map(item => [item.id, item]))
const ids = (items: ReadonlyArray<{ id: string }>) => items.map(item => item.id)
const sameOrder = <T>(l: readonly T[], r: readonly T[]) => l.length === r.length && l.every((item, i) => item === r[i])
const sourceOf = (list: { source?: LX.OnlineSource, sourceListId?: string }) => [list.source ?? undefined, list.sourceListId ?? undefined] as const
const sameTracks = (l: TrackBase[], r: TrackBase[]) =>
  l.length === r.length && l.every(({ id, digest }, i) => id === r[i].id && digest === r[i].digest)
const sameList = (l: ListBase, r: ListBase) => l.name === r.name && sameOrder(sourceOf(l), sourceOf(r)) && sameTracks(l.list, r.list)

export const mapPlaylistTracks = <T>(playlists: Playlists, project: (track: Track) => T) => {
  const tracks = (list: Track[]) => list.map(project)
  return {
    defaultList: tracks(playlists.defaultList),
    loveList: tracks(playlists.loveList),
    userList: playlists.userList.map(list => ({
      id: list.id,
      name: list.name,
      source: list.source ?? undefined,
      sourceListId: list.sourceListId ?? undefined,
      list: tracks(list.list),
    })),
  }
}

const contentBase = (playlists: Playlists, digest: Digest) =>
  mapPlaylistTracks(playlists, track => ({ id: track.id, digest: digest(track) }))

export const buildPlaylistBase = (playlists: Playlists, local: string, remote: string, digest: Digest): PlaylistBase =>
  ({ local, remote, ...contentBase(playlists, digest) })

export const playlistContentDigest = (playlists: Playlists, digest: Digest) => digest(contentBase(playlists, digest))

const maxTime = (...times: Array<number | null | undefined>) => {
  let best: number | null = null
  for (const value of times) {
    if (typeof value === 'number' && Number.isFinite(value) && (best === null || value > best)) best = value
  }
  return best
}

export const restorePlaylistBase = (base: PlaylistBase, candidates: readonly Playlists[], digest: Digest): Playlists | undefined => {
  const records = new Map<string, Map<string, Track>>()
  const times = new Map<string, number | null>()
  const add = (list: Track[]) => {
    for (const track of list) {
      let variants = records.get(track.id)
      if (!variants) records.set(track.id, variants = new Map())
      variants.set(digest(track), track)
    }
  }
  for (const candidate of candidates) {
    add(candidate.defaultList)
    add(candidate.loveList)
    for (const list of candidate.userList) {
      times.set(list.id, maxTime(times.get(list.id), list.locationUpdateTime))
      add(list.list)
    }
  }
  const restore = (reference: TrackBase[]) => {
    const tracks: Track[] = []
    for (const { id, digest } of reference) {
      const track = records.get(id)?.get(digest)
      if (!track) return undefined
      tracks.push(track)
    }
    return tracks
  }
  const defaultList = restore(base.defaultList)
  const loveList = restore(base.loveList)
  if (!defaultList || !loveList) return undefined
  const userList: Playlist[] = []
  for (const { list, ...header } of base.userList) {
    const tracks = restore(list)
    if (!tracks) return undefined
    userList.push({ ...header, list: tracks, locationUpdateTime: times.get(header.id) ?? null })
  }
  return { defaultList, loveList, userList }
}

const HEAD = Symbol('head')
const TAIL = Symbol('tail')

export const mergeOrder = (
  base: readonly string[],
  local: readonly string[],
  remote: readonly string[],
  retained: ReadonlySet<string>,
  decide?: (local: string[], remote: string[]) => Side,
) => {
  const left = new Set(local)
  const right = new Set(remote)
  const baseOrder = base.filter(id => left.has(id) && right.has(id) && retained.has(id))
  const stable = new Set(baseOrder)
  const localOrder = local.filter(id => stable.has(id))
  const remoteOrder = remote.filter(id => stable.has(id))
  const core = sameOrder(localOrder, remoteOrder) || sameOrder(remoteOrder, baseOrder)
    ? localOrder
    : sameOrder(localOrder, baseOrder) || decide?.(localOrder, remoteOrder) === 'remote' ? remoteOrder : localOrder

  const buckets = new Map<string | symbol, string[]>()
  const inserted = new Set<string>()
  const place = (side: readonly string[]) => {
    let anchor: string | symbol = HEAD
    let remaining = core.length
    for (const id of side) {
      if (stable.has(id)) {
        anchor = id
        remaining--
      } else if (retained.has(id) && !inserted.has(id)) {
        const key = remaining ? anchor : TAIL
        let bucket = buckets.get(key)
        if (!bucket) buckets.set(key, bucket = [])
        bucket.push(id)
        inserted.add(id)
      }
    }
  }
  place(remote)
  place(local)
  return [...buckets.get(HEAD) ?? [], ...core.flatMap(id => [id, ...buckets.get(id) ?? []]), ...buckets.get(TAIL) ?? []]
}

const conflictSide = <T>(base: T, l: T, r: T, same: (l: T, r: T) => boolean) => {
  if (same(l, r) || same(base, r)) return 'local'
  if (same(base, l)) return 'remote'
}
const equal = <T>(a: T, b: T) => a === b

const textLabel = (value: unknown) => typeof value === 'string' ? value : value == null ? '未设置' : JSON.stringify(value) ?? '未设置'
const textPair = (l: string, r: string): [string, string] => {
  let i = 0
  while (i < l.length && i < r.length && l[i] === r[i]) i++
  const start = Math.max(0, i - 24)
  const trim = (value: string) => (start ? '…' : '') + value.slice(start, start + 96) + (value.length > start + 96 ? '…' : '')
  return [trim(l), trim(r)]
}

const record = (value: unknown): value is Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value)

const orderPair = (l: string[], r: string[], title: (id: string) => string): [string, string] => {
  const index = l.findIndex((id, i) => id !== r[i])
  const start = Math.max(0, index - 1)
  const slice = (order: string[], label: (id: string) => string) =>
    (start ? '… ' : '') + order.slice(start, start + 4).map(label).join('、') + (order.length > start + 4 ? ' …' : '')
  const local = slice(l, title)
  const remote = slice(r, title)
  return local !== remote ? [local, remote] : [slice(l, id => `${title(id)} (${id})`), slice(r, id => `${title(id)} (${id})`)]
}
const trackLabel = (track: Track) => `${track.name} · ${track.singer}`
const listLabel = (list: Playlist | undefined) => list ? `保留「${list.name}」 · ${list.list.length} 首` : '删除此歌单'
const bindingLabel = (source: ReturnType<typeof sourceOf>) => source.some(Boolean) ? source.map(textLabel).join(' · ') : '未绑定'
const trackPair = (local: Track | undefined, remote: Track | undefined, digest: Digest): [string, string] => {
  if (!local || !remote) {
    return [
      local ? `保留 ${trackLabel(local)}` : '删除此歌曲',
      remote ? `保留 ${trackLabel(remote)}` : '删除此歌曲',
    ]
  }
  const differences: Array<[string, string]> = []
  const compare = (l: unknown, r: unknown, field = '') => {
    if (differences.length >= 4 || l === r) return
    if (record(l) && record(r)) {
      for (const key of new Set([...Object.keys(l), ...Object.keys(r)])) {
        compare(Object.prototype.hasOwnProperty.call(l, key) ? l[key] : undefined, Object.prototype.hasOwnProperty.call(r, key) ? r[key] : undefined, field ? `${field}.${key}` : key)
      }
    } else if (digest(l) !== digest(r)) {
      const [left, right] = textPair(textLabel(l), textLabel(r))
      differences.push([`${field}：${left}`, `${field}：${right}`])
    }
  }
  compare(local, remote)
  return differences.length
    ? [differences.map(pair => pair[0]).join('；'), differences.map(pair => pair[1]).join('；')]
    : textPair(trackLabel(local), trackLabel(remote))
}

const listPair = (l: Playlist | undefined, r: Playlist | undefined, digest: Digest): [string, string] => {
  const left = listLabel(l)
  const right = listLabel(r)
  if (!l || !r || left !== right) return [left, right]
  const lSource = bindingLabel(sourceOf(l))
  const rSource = bindingLabel(sourceOf(r))
  if (lSource !== rSource) return [`${left} · ${lSource}`, `${right} · ${rSource}`]
  return trackListPair(l.list, r.list, digest, [left, right])
}

const trackListPair = (l: Track[], r: Track[], digest: Digest,
  labels: [string, string] = [`${l.length} 首`, `${r.length} 首`]): [string, string] => {
  const [left, right] = labels
  if (l.length !== r.length) return labels
  for (const [i, track] of l.entries()) {
    const other = r[i]
    if (track.id !== other.id) {
      const local = trackLabel(track)
      const remote = trackLabel(other)
      return local !== remote
        ? [`${left} · #${i + 1} ${local}`, `${right} · #${i + 1} ${remote}`]
        : [`${left} · #${i + 1} ${local} (${track.id})`, `${right} · #${i + 1} ${remote} (${other.id})`]
    }
    if (digest(track) !== digest(other)) {
      const [local, remote] = trackPair(track, other, digest)
      return [`${left} · #${i + 1} ${local}`, `${right} · #${i + 1} ${remote}`]
    }
  }
  return [left, right]
}

// Without a common snapshot, missing lists may be creations or deletions. Require a choice
// for each differing list, rather than treating either side as an empty historical base.
export const mergeInitialPlaylists = (
  local: Playlists, remote: Playlists, digest: Digest,
  prepared: { local: PlaylistBase; remote: PlaylistBase }, choices?: ReadonlyMap<string, Side>,
): { playlists: Playlists; conflicts: PlaylistConflict[] } => {
  const { local: left, remote: right } = prepared
  const conflicts: PlaylistConflict[] = []
  const choose = (id: string, title: string, kind: PlaylistConflict['kind'], describe: () => [string, string]): Side => {
    const choice = choices?.get(id)
    if (choice) return choice
    const [local, remote] = describe()
    conflicts.push({ id, title, kind, local, remote })
    return 'local'
  }
  const pickTracks = (key: 'defaultList' | 'loveList', id: string, title: string) =>
    sameTracks(left[key], right[key]) || choose(id, title, 'playlist', () => trackListPair(local[key], remote[key], digest)) === 'local'
      ? local[key] : remote[key]
  const defaultList = pickTracks('defaultList', 'lists:initial:default', '试听列表')
  const loveList = pickTracks('loveList', 'lists:initial:love', '我的收藏')
  const leftLists = byId(left.userList), rightLists = byId(right.userList)
  const leftData = byId(local.userList), rightData = byId(remote.userList)
  const kept = new Map<string, Playlist>()
  for (const id of new Set([...leftLists.keys(), ...rightLists.keys()])) {
    const l = leftLists.get(id), r = rightLists.get(id)
    const lList = leftData.get(id), rList = rightData.get(id)
    const side = l && r && sameList(l, r) ? 'local' : choose('lists:initial:' + digest(['user', id]),
      (l ?? r)!.name, 'playlist', () => listPair(lList, rList, digest))
    const list = side === 'local' ? lList : rList
    if (list) kept.set(id, list)
  }
  // Shared directory entries always survive. Their order needs a decision only when it differs.
  // Unilateral retained entries use the same anchor rules as ordinary three-way merging.
  const localOrder = ids(left.userList), remoteOrder = ids(right.userList)
  const localCommon = localOrder.filter(id => rightLists.has(id))
  const remoteCommon = remoteOrder.filter(id => leftLists.has(id))
  const orderSide = sameOrder(localCommon, remoteCommon) ? 'local' : choose('lists:initial:order', '歌单目录', 'order',
    () => orderPair(localCommon, remoteCommon, id => kept.get(id)!.name))
  const order = mergeOrder(orderSide === 'local' ? remoteCommon : localCommon, localOrder, remoteOrder, new Set(kept.keys()))
  return { playlists: { defaultList, loveList, userList: order.map(id => kept.get(id)!) }, conflicts }
}

export const mergePlaylists = (
  base: PlaylistBase,
  local: Playlists,
  remote: Playlists,
  digest: Digest,
  choices?: ReadonlyMap<string, Side>,
  prepared?: { local: PlaylistBase; remote: PlaylistBase },
): { playlists: Playlists, conflicts: PlaylistConflict[], changes: { added: number, removed: number } } => {
  const left = prepared?.local ?? contentBase(local, digest)
  const right = prepared?.remote ?? contentBase(remote, digest)
  const conflicts: PlaylistConflict[] = []
  const choose = (
    kind: PlaylistConflict['kind'],
    key: readonly string[],
    title: string,
    describe: () => [string, string],
  ): Side => {
    const id = digest([kind, ...key])
    const choice = choices?.get(id)
    if (choice) return choice
    const [local, remote] = describe()
    conflicts.push({ id, kind, title, local, remote })
    return 'local'
  }

  const tracks = (
    key: string,
    title: string,
    old: TrackBase[],
    l: TrackBase[],
    r: TrackBase[],
    localTracks: Track[],
    remoteTracks: Track[],
  ) => {
    const oldItems = byId(old)
    const localItems = byId(l)
    const remoteItems = byId(r)
    const localData = byId(localTracks)
    const remoteData = byId(remoteTracks)
    const kept = new Map<string, Track>()
    for (const id of new Set([...localItems.keys(), ...remoteItems.keys()])) {
      const lDigest = localItems.get(id)?.digest
      const rDigest = remoteItems.get(id)?.digest
      const lTrack = localData.get(id)
      const rTrack = remoteData.get(id)
      const side = conflictSide(oldItems.get(id)?.digest, lDigest, rDigest, equal) ??
        choose('track', [key, id], `${title} · ${trackLabel((lTrack ?? rTrack)!)}`, () => trackPair(lTrack, rTrack, digest))
      const track = side === 'local' ? lTrack : rTrack
      if (track) kept.set(id, track)
    }
    const order = mergeOrder(ids(old), ids(l), ids(r), new Set(kept.keys()), (l, r) =>
      choose('order', [key], title, () => orderPair(l, r, id => trackLabel(kept.get(id)!))))
    return order.map(id => kept.get(id)!)
  }

  const defaultList = tracks('default', '试听列表', base.defaultList, left.defaultList, right.defaultList, local.defaultList, remote.defaultList)
  const loveList = tracks('love', '我的收藏', base.loveList, left.loveList, right.loveList, local.loveList, remote.loveList)
  const oldLists = byId(base.userList)
  const leftLists = byId(left.userList)
  const rightLists = byId(right.userList)
  const leftData = byId(local.userList)
  const rightData = byId(remote.userList)
  const kept = new Map<string, Playlist>()

  for (const id of new Set([...leftLists.keys(), ...rightLists.keys()])) {
    const old = oldLists.get(id)
    const l = leftLists.get(id)
    const r = rightLists.get(id)
    const lList = leftData.get(id)
    const rList = rightData.get(id)
    const title = l?.name ?? r!.name
    const locationUpdateTime = maxTime(lList?.locationUpdateTime, rList?.locationUpdateTime)
    if (!old || !l || !r) {
      const side = conflictSide(old, l, r, (a, b) => a && b ? sameList(a, b) : a === b) ??
        choose('playlist', [id], title, () => listPair(lList, rList, digest))
      const list = side === 'local' ? lList : rList
      if (list) kept.set(id, { ...list, locationUpdateTime })
      continue
    }
    const nameSide = conflictSide(old.name, l.name, r.name, equal) ??
      choose('name', [id], title, () => textPair(l.name, r.name))
    const name = nameSide === 'local' ? l.name : r.name
    const lSource = sourceOf(l)
    const rSource = sourceOf(r)
    const sourceSide = conflictSide(sourceOf(old), lSource, rSource, sameOrder) ??
      choose('source', [id], title, () => textPair(bindingLabel(lSource), bindingLabel(rSource)))
    const [source, sourceListId] = sourceSide === 'local' ? lSource : rSource
    const list = tracks(id, name, old.list, l.list, r.list, lList!.list, rList!.list)
    kept.set(id, { id, name, source, sourceListId, list, locationUpdateTime })
  }
  const order = mergeOrder(ids(base.userList), ids(left.userList), ids(right.userList), new Set(kept.keys()), (l, r) =>
    choose('order', [], '歌单目录', () => orderPair(l, r, id => kept.get(id)!.name)))
  const playlists = { defaultList, loveList, userList: order.map(id => kept.get(id)!) }

  const changes = { added: 0, removed: 0 }
  const changeTracks = (before: Track[], after: Track[]) => {
    const l = new Set(ids(before))
    const r = new Set(ids(after))
    for (const id of r) if (!l.has(id)) changes.added++
    for (const id of l) if (!r.has(id)) changes.removed++
  }
  changeTracks(local.defaultList, defaultList)
  changeTracks(local.loveList, loveList)
  for (const id of new Set([...leftData.keys(), ...kept.keys()])) {
    changeTracks(leftData.get(id)?.list ?? [], kept.get(id)?.list ?? [])
  }
  return { playlists, conflicts, changes }
}

export interface PlaylistWrite {
  id: string
  beforeLocal: PlaylistBase
  beforeRemote: string
  beforeRemoteMissing: boolean
  planned: PlaylistBase
  confirmed: boolean
}

export interface PendingPlaylistWrite extends PlaylistWrite {
  // If the recovery PUT didn't land, keep the older unresolved decision.
  // This is one bounded predecessor, never a chain of attempts.
  retry?: PlaylistWrite
}

export interface AppliedPlaylistWrite {
  id: string
  base: PlaylistBase
}

export const recoverPlaylistWrite = (
  pending: PendingPlaylistWrite,
  applied: AppliedPlaylistWrite | undefined,
  local: Playlists,
  remote: Playlists | undefined,
  hash: Digest,
  choices?: ReadonlyMap<string, Side>,
) => {
  if (!remote) return { action: !pending.confirmed && !pending.retry && pending.beforeRemoteMissing ? 'replan' as const : 'review' as const }
  const localDigest = playlistContentDigest(local, hash)
  const remoteDigest = playlistContentDigest(remote, hash)
  if (localDigest === remoteDigest) return { action: 'complete' as const, playlists: local }

  const write = applied?.id !== pending.id && !pending.confirmed && remoteDigest !== pending.planned.remote &&
    remoteDigest === pending.beforeRemote && pending.retry ? pending.retry : pending
  if (applied?.id === write.id) {
    return { action: 'merge' as const, ...mergePlaylists(applied.base, local, remote, hash, choices), knownWrite: { ...write, confirmed: true } }
  }
  if (!write.confirmed && remoteDigest !== write.planned.remote) {
    return { action: remoteDigest === write.beforeRemote ? 'replan' as const : 'review' as const }
  }
  const knownWrite = { ...write, confirmed: true }
  if (localDigest === write.planned.local) {
    return { action: 'merge' as const, ...mergePlaylists(write.planned, local, remote, hash, choices), knownWrite }
  }
  if (remoteDigest === write.planned.remote) {
    return { action: 'merge' as const, ...mergePlaylists(write.beforeLocal, local, remote, hash, choices), knownWrite }
  }
  const planned = restorePlaylistBase(write.planned, [local, remote], hash)
  if (!planned) return { action: 'review' as const }
  const replay = mergePlaylists(write.beforeLocal, local, planned, hash, choices)
  if (replay.conflicts.length) return { action: 'review' as const }
  return { action: 'merge' as const, ...mergePlaylists(write.planned, replay.playlists, remote, hash, choices), knownWrite }
}
