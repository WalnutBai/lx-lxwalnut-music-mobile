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
  // Only first-sync units whose decision is still outstanding lack a common ancestor.
  initialUnits?: string[]
}

export interface PlaylistConflict {
  id: string
  kind: 'playlist' | 'name' | 'source' | 'track' | 'order'
  title: string
  local: string
  remote: string
  playlistUnit: string
  playlistTitle: string
  membership?: boolean
}

const userUnit = (id: string) => 'user:' + id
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

// First-sync units must not treat absent entries as historical deletions.
export const initialPlaylistBase = (local: Playlists, remote: Playlists): PlaylistBase => ({
  local: '', remote: '', defaultList: [], loveList: [], userList: [],
  initialUnits: ['default', 'love', 'directory', ...new Set([...local.userList, ...remote.userList].map(item => userUnit(item.id)))],
})

export const mergeInitialPlaylists = (
  local: Playlists, remote: Playlists, digest: Digest,
  prepared: { local: PlaylistBase; remote: PlaylistBase }, choices?: ReadonlyMap<string, Side>,
) => mergePlaylists(initialPlaylistBase(local, remote), local, remote, digest, choices, prepared)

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
  const initial = new Set(base.initialUnits)
  const choose = (
    kind: PlaylistConflict['kind'],
    key: readonly string[],
    title: string,
    playlistUnit: string,
    playlistTitle: string,
    describe: () => [string, string],
    membership = false,
    initialId?: string,
  ): Side => {
    const id = initialId ?? digest([kind, ...key])
    const choice = choices?.get(id)
    if (choice) return choice
    const [local, remote] = describe()
    conflicts.push({ id, kind, title, local, remote, playlistUnit, playlistTitle, ...(membership ? { membership } : {}) })
    return 'local'
  }

  const tracks = (
    key: string,
    unit: string,
    title: string,
    playlistTitle: string,
    old: TrackBase[],
    l: TrackBase[],
    r: TrackBase[],
    localTracks: Track[],
    remoteTracks: Track[],
  ) => {
    if (initial.has(unit)) {
      return sameTracks(l, r) || choose('playlist', [key], title, unit, playlistTitle,
        () => trackListPair(localTracks, remoteTracks, digest), false, 'lists:initial:' + key) === 'local'
        ? localTracks : remoteTracks
    }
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
        choose('track', [key, id], `${title} · ${trackLabel((lTrack ?? rTrack)!)}`, unit, playlistTitle, () => trackPair(lTrack, rTrack, digest))
      const track = side === 'local' ? lTrack : rTrack
      if (track) kept.set(id, track)
    }
    const order = mergeOrder(ids(old), ids(l), ids(r), new Set(kept.keys()), (l, r) =>
      choose('order', [key], title, unit, playlistTitle, () => orderPair(l, r, id => trackLabel(kept.get(id)!))))
    return order.map(id => kept.get(id)!)
  }

  const defaultList = tracks('default', 'default', '试听列表', '试听列表', base.defaultList, left.defaultList, right.defaultList, local.defaultList, remote.defaultList)
  const loveList = tracks('love', 'love', '我的收藏', '我的收藏', base.loveList, left.loveList, right.loveList, local.loveList, remote.loveList)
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
    const unit = userUnit(id)
    if (initial.has(unit) || !old || !l || !r) {
      const initialId = initial.has(unit) ? 'lists:initial:' + digest(['user', id]) : undefined
      const automatic = initialId ? l && r && sameList(l, r) ? 'local' : undefined
        : conflictSide(old, l, r, (a, b) => a && b ? sameList(a, b) : a === b)
      const side = automatic ?? choose('playlist', [id], title, unit, title,
        () => listPair(lList, rList, digest), !l || !r, initialId)
      const list = side === 'local' ? lList : rList
      if (list) kept.set(id, { ...list, locationUpdateTime })
      continue
    }
    const nameSide = conflictSide(old.name, l.name, r.name, equal) ??
      choose('name', [id], title, unit, title, () => textPair(l.name, r.name))
    const name = nameSide === 'local' ? l.name : r.name
    const lSource = sourceOf(l)
    const rSource = sourceOf(r)
    const sourceSide = conflictSide(sourceOf(old), lSource, rSource, sameOrder) ??
      choose('source', [id], title, unit, title, () => textPair(bindingLabel(lSource), bindingLabel(rSource)))
    const [source, sourceListId] = sourceSide === 'local' ? lSource : rSource
    const list = tracks(id, unit, name, title, old.list, l.list, r.list, lList!.list, rList!.list)
    kept.set(id, { id, name, source, sourceListId, list, locationUpdateTime })
  }
  const localOrder = ids(left.userList), remoteOrder = ids(right.userList)
  const retained = new Set(kept.keys())
  // Until membership is settled, directory order has no stable set of entries to compare.
  let order: string[]
  if (conflicts.some(row => row.membership)) {
    order = [...localOrder.filter(id => retained.has(id)), ...remoteOrder.filter(id => retained.has(id) && !leftLists.has(id))]
  } else if (initial.has('directory')) {
    const localCommon = localOrder.filter(id => rightLists.has(id))
    const remoteCommon = remoteOrder.filter(id => leftLists.has(id))
    const side = sameOrder(localCommon, remoteCommon) ? 'local' : choose('order', [], '歌单目录', 'directory', '歌单目录',
      () => orderPair(localCommon, remoteCommon, id => kept.get(id)!.name), false, 'lists:initial:order')
    order = mergeOrder(side === 'local' ? remoteCommon : localCommon, localOrder, remoteOrder, retained)
  } else {
    order = mergeOrder(ids(base.userList), localOrder, remoteOrder, retained, (l, r) =>
      choose('order', [], '歌单目录', 'directory', '歌单目录', () => orderPair(l, r, id => kept.get(id)!.name)))
  }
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

// Keep one common snapshot: copy unchanged ancestors for outstanding units, and
// the newly agreed content for completed units. Directory order is a separate unit.
const preserveUnits = <T extends { defaultList: unknown; loveList: unknown; userList: Array<{ id: string }> }>(
  settled: T, previous: T, unresolved: ReadonlySet<string>,
): T => {
  const kept = new Map(settled.userList.filter(list => !unresolved.has(userUnit(list.id))).map(list => [list.id, list]))
  for (const list of previous.userList) if (unresolved.has(userUnit(list.id))) kept.set(list.id, list)
  const primary = unresolved.has('directory') ? previous.userList : settled.userList
  const secondary = unresolved.has('directory') ? settled.userList : previous.userList
  const order = [...new Set([...ids(primary), ...ids(secondary)])].filter(id => kept.has(id))
  return {
    ...settled,
    defaultList: unresolved.has('default') ? previous.defaultList : settled.defaultList,
    loveList: unresolved.has('love') ? previous.loveList : settled.loveList,
    userList: order.map(id => kept.get(id)!),
  }
}

const preserveBase = (settled: PlaylistBase, previous: PlaylistBase, unresolved: ReadonlySet<string>): PlaylistBase => {
  const result = preserveUnits(settled, previous, unresolved)
  const initialUnits = previous.initialUnits?.filter(unit => unresolved.has(unit))
  return { ...result, initialUnits: initialUnits?.length ? initialUnits : undefined }
}

export const planPartialPlaylists = (
  base: PlaylistBase, merged: ReturnType<typeof mergePlaylists>, local: Playlists, remote: Playlists, hash: Digest,
) => {
  const unresolved = new Set(merged.conflicts.map(row => row.playlistUnit))
  if (merged.conflicts.some(row => row.membership)) unresolved.add('directory')
  if (!unresolved.size) return { local: merged.playlists, remote: merged.playlists, conflicts: merged.conflicts }
  const common = preserveBase(buildPlaylistBase(merged.playlists, '', '', hash), base, unresolved)
  return {
    local: preserveUnits(merged.playlists, local, unresolved),
    remote: preserveUnits(merged.playlists, remote, unresolved),
    conflicts: merged.conflicts,
    partial: { base: common, unresolved: [...unresolved] },
  }
}

export interface PlaylistWrite {
  id: string
  beforeLocal: PlaylistBase
  beforeRemote: string
  beforeRemoteMissing: boolean
  planned: PlaylistBase
  confirmed: boolean
  // A partial write has distinct local and remote outputs and a mixed common base.
  partial?: { local: PlaylistBase; base: PlaylistBase; unresolved: string[] }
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
  const merge = (base: PlaylistBase, left = local) => ({
    action: 'merge' as const, ...mergePlaylists(base, left, remote, hash, choices), mergeBase: base, knownWrite: { ...write, confirmed: true },
  })
  if (applied?.id === write.id) return merge(write.partial?.base ?? applied.base)
  if (!write.confirmed && remoteDigest !== write.planned.remote) {
    return { action: remoteDigest === write.beforeRemote ? 'replan' as const : 'review' as const }
  }
  const localPlan = write.partial?.local ?? write.planned
  const common = write.partial?.base ?? write.planned
  const pendingUnits = new Set(write.partial?.unresolved)
  const before = write.partial ? preserveBase(write.beforeLocal, common, pendingUnits) : write.beforeLocal
  if (localDigest === localPlan.local) return merge(common)
  if (remoteDigest === write.planned.remote) return merge(before)
  // An unresolved unit was never going to be restored. Don't require its old
  // songs to still be available when reconstructing the interrupted local plan.
  const replayPlan = write.partial
    ? preserveUnits(localPlan, buildPlaylistBase(local, '', '', hash), pendingUnits) : localPlan
  const planned = restorePlaylistBase(replayPlan, [local, remote], hash)
  if (!planned) return { action: 'review' as const }
  const replay = mergePlaylists(write.beforeLocal, local, planned, hash, choices)
  if (replay.conflicts.length) return { action: 'review' as const }
  return merge(common, replay.playlists)
}
