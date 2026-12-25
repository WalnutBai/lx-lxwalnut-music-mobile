import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import {
  applyWebDAVSourceDownload, buildWebDAVSourceUpload, getLocalWebDAVSources, sourceMapping, pairSources,
  prepareWebDAVSources, mergeWebDAVSources, sourceScriptDigests, sourceMappingComplete, withSourceDigests, type WebDAVSourceMapping,
} from './webdavSources'
import {
  applyWebDAVCookieDownload, applyWebDAVLogout, buildWebDAVCookieUpload, buildWebDAVLogoutUpload,
  chooseCookieDirection, compareWebDAVCookieAccounts, describeWebDAVCookie, ensureWebDAVCookiePersistence, getLocalWebDAVCookieState, getRawWebDAVCookieState,
  getRemoteWebDAVCookieState, projectWebDAVCookies, verifyCookieSide, WEBDAV_COOKIE_PLATFORMS,
  type CookieSide, type CookieEntries, type CookieDirection, type WebDAVCookiePlatform,
} from './webdavCookies'
import type { WebDAVCookieProof } from '@/core/platformAccount'
import { captureQQSession } from '@/utils/musicSdk/tx/qqSessionAccess'
import type { QQSessionSnapshot, QQCommitRotation } from '@/utils/musicSdk/tx/qqSession'
import type { SharedFileRead } from '@/utils/webdav'
import { cookieIntentPatch, currentCookieIntent, type WebDAVCookieIdentity } from './webdavCookieIntent'
import {
  chooseCurrentRows, decideSharedDirection, digest, getRecord, hadStoredSources, objectRecord, readTarget, safeWebDAVFailure,
  saveRecord, sharedRecordComplete, WebDAVSyncFailure, writeTarget, type SharedTarget,
  type WebDAVChoice, type WebDAVConflictRow, type WebDAVMode, type WebDAVSourceSummary,
} from './webdavSharedState'

type Options = {
  target: SharedTarget
  legacy: SharedTarget
  mode: WebDAVMode
  choices: Readonly<Record<string, WebDAVChoice>>
  isCurrent: () => boolean
  readLegacyBackup?: () => Promise<LX.ConfigFile.AllDataV3['data'] | undefined>
  getRevision: () => number
}
const parseEnvelope = (body: string, version?: string) => {
  const result: unknown = JSON.parse(body)
  if (!objectRecord(result) || !objectRecord(result.data) ||
      (version && result.version !== undefined && result.version !== version)) {
    throw new WebDAVSyncFailure('云端备份格式无效')
  }
  return { envelope: result, data: result.data }
}
const changed = () => new WebDAVSyncFailure('同步内容已变化，请重新查看')
const missing = () => new WebDAVSyncFailure('云端未找到备份文件')
const failedWrite = (kind: 'missing_validator' | 'precondition_failed') =>
  new WebDAVSyncFailure(kind === 'missing_validator' ? '云端没有可用的写入版本，未覆盖' : '云端已变化，请重新同步')
const SOURCE = 'userApis'
type SourcePending = {
  before: WebDAVSourceMapping
  beforeRemote: string
  plannedRemote: string
  recoverable: boolean
  confirmed?: boolean
  applying?: boolean
}
type SourceMappingState = WebDAVSourceMapping | { base: WebDAVSourceMapping; pending: SourcePending; mergeBase?: boolean }

export const syncSharedSources = async (options: Options) => {
  const { target, legacy, mode, choices, isCurrent, getRevision } = options
  const record = await getRecord<SourceMappingState>(target)
  const pendingState = record.mapping && !Array.isArray(record.mapping) ? record.mapping : undefined
  const pending = pendingState?.pending
  const storedMapping = pendingState?.base ?? (Array.isArray(record.mapping) ? record.mapping : [])
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  const parsed = current.kind === 'present' ? parseEnvelope(current.body, '2') : undefined
  if (!isCurrent()) throw changed()
  const old = !parsed && record.remote === undefined && !pending?.confirmed ? await readTarget(legacy, mode === 'resolve') : undefined
  const oldSources = old?.kind === 'present' ? parseEnvelope(old.body).data.userApis : undefined
  const backupSources = !parsed && old && oldSources === undefined && isCurrent()
    ? (await options.readLegacyBackup?.())?.userApis : undefined
  const remote = parsed?.data ?? oldSources ?? backupSources
  const revision = getRevision()
  const expectStored = hadStoredSources(record.mapping)
  const readLocal = async () => prepareWebDAVSources(await getLocalWebDAVSources(expectStored))
  const localData = await readLocal()
  const remoteData = remote === undefined ? undefined : prepareWebDAVSources(remote)
  const L = localData.rows
  const R = remoteData?.rows
  const stillCurrent = () => isCurrent() && revision === getRevision()
  if (!stillCurrent()) throw changed()
  const hash = (entries: typeof L) => digest(entries.map(entry => entry.script))
  const hashScript = sourceScriptDigests()
  const LHash = hash(L)
  const RHash = R ? hash(R) : ''
  const ids = (list: typeof L) => list.map(row => row.id)
  const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i])
  const sameContent = (a: typeof L, b: typeof L) => a.length === b.length &&
    a.every((row, i) => row.id === b[i].id && row.script === b[i].script)
  const cloudProof = (rows: typeof L, bodyHash: string) => digest([ids(rows), bodyHash])
  const observed = () => parsed && R ? cloudProof(R, RHash) : ''
  const recovered = pending && (pending.confirmed || observed() === pending.plannedRemote)
  const previousMapping = recovered ? pending.before : storedMapping
  const pairs = R ? pairSources(L, R, previousMapping) : undefined
  const fence = digest([ids(L), R && ids(R), LHash, RHash, record.mapping])
  const hasBase = record.local !== undefined && record.remote !== undefined && record.local === record.remote && record.mapping !== undefined
  const localUnchanged = hasBase && record.local === LHash && sameOrder(ids(L), previousMapping.map(row => row.localId))
  const remoteUnchanged = hasBase && R && record.remote === RHash && sameOrder(ids(R), previousMapping.map(row => row.cloudId))
  const identical = !!R && LHash === RHash && L.every((row, i) => pairs!.localToCloud.get(row.id) === R[i]?.id)
  let direction: ReturnType<typeof decideSharedDirection> | 'merge' =
    decideSharedDirection(record, !!R, LHash, RHash, L.length === 0)
  if (pending && !identical && (recovered
    ? !R || !pending.recoverable || pending.applying
    : observed() !== pending.beforeRemote)) direction = 'conflict'
  else if (R) {
    if (pairs!.ambiguous) direction = 'conflict'
    else if (identical) direction = 'equal'
    else if (recovered || pendingState?.mergeBase) direction = 'merge'
    else if (hasBase) direction = localUnchanged ? 'download' : remoteUnchanged ? 'upload' : 'merge'
    else if (direction === 'equal') direction = 'conflict'
  }
  const show = (list: typeof L, other: typeof L): WebDAVSourceSummary => {
    const otherSet = new Set(other.map(item => item.script))
    const changes = list.filter(item => !otherSet.has(item.script))
    const visible = changes.length ? changes : list
    return { kind: 'sources', count: list.length, examples: visible.slice(0, 5).map(item =>
      `${item.name} (${hashScript(item.script).slice(0, 8)})`) }
  }
  const wholeConflict = (): WebDAVConflictRow => {
    let local = show(L, R ?? [])
    let remote = R ? show(R, L) : undefined
    if (R && remote && local.count === remote.count && sameOrder(local.examples, remote.examples)) {
      const index = Math.max(0, L.findIndex((row, i) =>
        row.script !== R[i]?.script || pairs?.localToCloud.get(row.id) !== R[i]?.id))
      const aroundChange = (list: typeof L): WebDAVSourceSummary => ({
        kind: 'sources', count: list.length,
        examples: list.slice(index, index + 5).map((item, i) => `#${index + i + 1} ${item.name} (${item.id})`),
      })
      local = aroundChange(L)
      remote = aroundChange(R)
    }
    return { id: SOURCE, title: '自定义音源', local, remote: remote ?? '云端文件不存在（可以用本地重建）', remoteMissing: R === undefined,
      hint: pending ? '上次同步未完成，请选择保留的数据' : undefined }
  }
  let merged = direction === 'merge'
    ? mergeWebDAVSources(localData, remoteData!, previousMapping, pairs!, hashScript) : undefined
  const rows: WebDAVConflictRow[] = direction === 'conflict' ? [wholeConflict()] : merged?.conflicts ?? []
  const saveConflicts = async () => {
    if (record.fence !== fence || digest(record.conflicts ?? []) !== digest(rows))
      await saveRecord(target, { ...record, conflicts: rows, fence })
  }
  if (mode === 'upload' || mode === 'download') { direction = mode; merged = undefined }
  else if (mode === 'resolve') {
    const selected = chooseCurrentRows(rows, SOURCE, choices, record, fence)
    if (!selected || !stillCurrent()) {
      if (stillCurrent()) await saveConflicts()
      throw changed()
    }
    if (direction === 'conflict') direction = selected.get(SOURCE) === 'local' ? 'upload' : 'download'
    else {
      merged = mergeWebDAVSources(localData, remoteData!, previousMapping, pairs!, hashScript, selected)
      if (merged.conflicts.length) throw changed()
    }
  } else if (mode === 'inspect' || rows.length) {
    if (!stillCurrent()) throw changed()
    if (rows.length || record.conflicts?.length) await saveConflicts()
    return rows
  }
  if (!stillCurrent()) throw changed()
  if (direction === 'download' && !R) throw missing()
  let mapping: WebDAVSourceMapping
  let resultData = merged?.data ?? remoteData
  const resultPairs = merged?.pairs ?? pairs
  if (direction === 'upload') {
    const previous = remoteData ?? prepareWebDAVSources({ list: [], scripts: {} })
    const built = buildWebDAVSourceUpload(localData, previous, pairs ?? pairSources(L, previous.rows, previousMapping))
    resultData = prepareWebDAVSources(built.data)
    mapping = built.mapping
  } else {
    mapping = sourceMapping(L, resultPairs!)
  }
  const finalRows = resultData!.rows
  const next = direction === 'upload' ? LHash : resultData === remoteData ? RHash : hash(finalRows)
  const upload = mode !== 'download' && (!parsed || !R || !sameContent(finalRows, R))
  let receipt = pendingState
  if (upload) {
    const beforeIds = new Map(previousMapping.map(row => [row.localId, row.cloudId]))
    for (const [localId, cloudId] of resultPairs?.localToCloud ?? []) beforeIds.set(localId, cloudId)
    for (const { localId, cloudId } of mapping) beforeIds.set(localId, cloudId)
    const before = L.flatMap(row => {
      const cloudId = beforeIds.get(row.id)
      return cloudId === undefined ? [] : [{ localId: row.id, cloudId, digest: hashScript(row.script) }]
    })
    receipt = { base: previousMapping, mergeBase: recovered ? true : pendingState?.mergeBase,
      pending: { before, beforeRemote: observed(), plannedRemote: cloudProof(finalRows, next), recoverable: before.length === L.length } }
    if (!sameContent((await readLocal()).rows, L) || !stillCurrent()) throw changed()
    // A failed local apply must not make an uploaded-then-deleted source look newly added.
    await saveRecord(target, { ...record, mapping: receipt })
    const result = await writeTarget(target, JSON.stringify({
      ...parsed?.envelope, version: '2', lastModified: Date.now(), data: resultData!.backup,
    }), current, stillCurrent, mode === 'upload')
    if (result !== 'written') {
      await saveRecord(target, record)
      if (result === 'precondition_failed' && isCurrent()) await syncSharedSources({ ...options, mode: 'inspect' })
      throw failedWrite(result)
    }
    receipt = { ...receipt, pending: { ...receipt.pending, confirmed: true } }
  }
  if (direction === 'download' || direction === 'merge') {
    if (!stillCurrent()) {
      if (receipt && (upload || recovered)) await saveRecord(target, { ...record, mapping: receipt })
      throw changed()
    }
    if (receipt && (upload || recovered)) {
      receipt = { ...receipt, pending: { ...receipt.pending, applying: true } }
      await saveRecord(target, { ...record, mapping: receipt })
    }
    mapping = await applyWebDAVSourceDownload(localData, resultData!, resultPairs!, stillCurrent)
  }
  if (!isCurrent()) throw changed()
  // A verified unchanged round can reuse the per-source base, including its ordered IDs.
  const canReuse = record.local === next && record.remote === next &&
    !pending && sourceMappingComplete(previousMapping, L) && mapping.every((row, i) =>
      previousMapping[i]?.localId === row.localId && previousMapping[i]?.cloudId === row.cloudId) &&
    previousMapping.length === mapping.length
  if (canReuse) mapping = previousMapping
  else {
    const byCloud = new Map(finalRows.map(row => [row.id, row]))
    mapping = withSourceDigests(mapping, mapping.map(row => ({ ...byCloud.get(row.cloudId)!, id: row.localId })), hashScript)
  }
  const completed = mode === 'download' && current.kind === 'missing' ? { mapping } : sharedRecordComplete(next, next, mapping)
  if (digest(record) !== digest(completed)) await saveRecord(target, completed)
  return []
}

const COOKIE_TITLES: Record<WebDAVCookiePlatform, string> = { tx: 'QQ 音乐 Cookie', wy: '网易云音乐 Cookie', kg: '酷狗音乐 Cookie' }
export const cookieSideHash = (side: CookieSide): string =>
  side.kind === 'cookie' ? digest([side.entry.cookie, side.entry.source]) :
    side.kind === 'logout' ? digest(['logout', side.identity]) : side.kind === 'empty' ? '' : side.kind
const privateMobileCookieKeys = ['common.xiaomi_cookie', 'common.xiaomi_service_token', 'common.wy_serpapi_key'] as const
const portableMobileCookieFields = (map: unknown) => objectRecord(map)
  ? Object.fromEntries(privateMobileCookieKeys.flatMap(key =>
    typeof map[key] === 'string' && map[key].trim() ? [[key, map[key]]] : [],
  )) as Partial<LX.AppSetting>
  : {}

type CookieProof = { cookie: string; proof: WebDAVCookieProof }
type CookieComparison = {
  local: CookieSide
  LHash: string
  RHash: string
  L: CookieSide
  R: CookieSide
  record: Awaited<ReturnType<typeof getRecord>>
}
type CookieRound = {
  data: Promise<Awaited<ReturnType<typeof readCookieRound>>>
  memo: Map<string, Promise<CookieSide>>
  qq?: { raw: string; comparison: Promise<CookieComparison> }
  users: number
  qqClaimed?: () => boolean
  recorded?: Promise<void>
}
export type QQCookiePlan = {
  direction: CookieDirection
  round: CookieRound
  current: SharedFileRead
  remoteHash?: string
  localProof?: WebDAVCookieProof
  adoptedProof?: WebDAVCookieProof
}
export type QQPublication = { cookie: string; proof: Extract<WebDAVCookieProof, { status: 'valid' }>; isCurrent: () => boolean; round?: CookieRound }
type QQOperation =
  | { kind: 'preflight'; commit: QQCommitRotation; identity?: WebDAVCookieIdentity; candidate?: CookieProof }
  | { kind: 'publish'; publication: QQPublication; only: boolean }
type CookieSyncOptions = Options & { scope?: string; qq?: QQOperation; onlyCookie?: WebDAVCookiePlatform }

type CookieWork = { round?: CookieRound; owner?: () => boolean }
const activeCookieWork = new Map<string, CookieWork>()
const cookieScope = (target: SharedTarget, scope: string) => target.key + ':' + scope
const cookieWork = (key: string) => {
  let work = activeCookieWork.get(key)
  if (!work) { work = {}; activeCookieWork.set(key, work) }
  return work
}
const releaseWork = (key: string, work: CookieWork) => {
  if (!work.round && !work.owner && activeCookieWork.get(key) === work) activeCookieWork.delete(key)
}

export const claimQQCookieRenewal = (target: SharedTarget, scope: string, isCurrent: () => boolean) => {
  const key = cookieScope(target, scope)
  const work = cookieWork(key)
  if (work.owner?.()) return () => {}
  work.owner = isCurrent
  return () => {
    if (work.owner === isCurrent) delete work.owner
    releaseWork(key, work)
  }
}

const readCookieRound = async (options: Options) => {
  const { target, legacy, mode } = options
  const fileRecord = await getRecord(target)
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  const parsed = current.kind === 'present' ? parseEnvelope(current.body, '3') : undefined
  if (!parsed && fileRecord.remote) throw missing()
  const old = !parsed ? await readTarget(legacy, mode === 'resolve' || mode === 'inspect') : undefined
  const oldData = old?.kind === 'present' ? parseEnvelope(old.body).data : undefined
  if (parsed && (('cookies' in parsed.data && !objectRecord(parsed.data.cookies)) ||
      ('loggedOut' in parsed.data && !objectRecord(parsed.data.loggedOut)))) {
    throw new WebDAVSyncFailure('Cookie 备份格式无效')
  }
  const legacyBackup = !parsed && old?.kind === 'missing' ? await options.readLegacyBackup?.() : undefined
  const legacyCookieMap = legacyBackup?.cookies ?? (legacyBackup?.settings
    ? Object.fromEntries(Object.entries(legacyBackup.settings).filter(([key]) => [
      'common.tx_cookie', 'common.tx_cookie_source', 'common.wy_cookie', 'common.kg_cookie',
      'common.xiaomi_cookie', 'common.xiaomi_service_token', 'common.wy_serpapi_key',
    ].includes(key))) : undefined)
  const cloud = parsed?.data.cookies ?? oldData?.cookies ?? oldData ?? legacyCookieMap
  const loggedOut = parsed?.data.loggedOut
  return { fileRecord, current, parsed, oldData, legacyCookieMap, cloud, loggedOut }
}

export const syncSharedCookies = async (options: CookieSyncOptions) => {
  const refresh = options.mode === 'resolve' || options.mode === 'inspect'
  const scope = cookieScope(options.target, options.scope ?? '')
  const publication = options.qq?.kind === 'publish' ? options.qq.publication : undefined
  const work = cookieWork(scope)
  let round = !refresh ? work.round ?? publication?.round : undefined
  if (!round) round = { data: readCookieRound(options), memo: new Map(), users: 0 }
  if (!refresh) work.round = round
  if (options.qq?.kind === 'preflight') round.qqClaimed = work.owner
  round.users++
  try { return await syncCookieRound(options, round, () => !!work.owner?.()) }
  finally {
    if (!--round.users && work.round === round) delete work.round
    releaseWork(scope, work)
  }
}

const syncCookieRound = async (options: CookieSyncOptions, round: CookieRound, renewalOwnsQQ: () => boolean) => {
  const { target, mode, choices, isCurrent, getRevision } = options
  const { fileRecord, current, parsed, oldData, legacyCookieMap, cloud, loggedOut } = await round.data
  const recordFilePresent = () => fileRecord.remote ? Promise.resolve() : (round.recorded ??= saveRecord(target, sharedRecordComplete('present', 'present')))
  const preflight = options.qq?.kind === 'preflight' ? options.qq : undefined
  const publication = options.qq?.kind === 'publish' ? options.qq.publication : undefined
  const onlyQQ = !!preflight || (options.qq?.kind === 'publish' && options.qq.only)
  const yieldQQ = () => (mode === 'sync' || mode === 'inspect') && !preflight && !publication && (round.qqClaimed?.() || renewalOwnsQQ())
  const rows: WebDAVConflictRow[] = []
  const failures: string[] = []
  const revision = getRevision()
  const mobileUpload = mode === 'upload' ? portableMobileCookieFields(settingState.setting) : {}
  const mobileDownload = mode === 'download' ? portableMobileCookieFields(cloud) : {}
  const uploads: Partial<Record<WebDAVCookiePlatform, CookieSide>> = {}
  const uploadRecords: Array<{ platform: WebDAVCookiePlatform; hash: string; stillCurrent: () => boolean }> = []
  let qq: QQCookiePlan | undefined
  let resolvedQQ: { snapshot: QQSessionSnapshot; proof: WebDAVCookieProof; round: CookieRound; current: SharedFileRead } | undefined
  const candidateProof = preflight?.candidate ?? publication
  const proofMemo = round.memo
  const verify = (platform: WebDAVCookiePlatform, side: CookieSide, hash: string) => {
    if (side.kind !== 'cookie') return Promise.resolve(side)
    const key = platform + ':' + hash
    const proof = platform === 'tx' && candidateProof?.cookie === side.entry.cookie ? candidateProof.proof : undefined
    let job = proof ? undefined : proofMemo.get(key)
    if (!job) {
      job = verifyCookieSide(platform, proof ? { ...side, proof } : side)
      proofMemo.set(key, job)
    }
    return job.then(result => result.kind === 'cookie' ? { ...result, explicitLogin: side.explicitLogin } : result)
  }
  const describe = (platform: WebDAVCookiePlatform, side: CookieSide) => side.kind === 'logout'
    ? side.identity ? '已退出 · 尾号 ' + side.identity.accountId.slice(-4) : '已退出 · 账号无法确认'
    : describeWebDAVCookie(platform, side.kind === 'cookie' ? side.entry : undefined, side.kind === 'cookie' ? side.proof : undefined)
  const selectable = (side: CookieSide) => side.kind === 'logout' || (side.kind === 'cookie' && side.proof?.status === 'valid')
  const settleIntent = async (platform: WebDAVCookiePlatform, stillCurrent: () => boolean) => {
    if (stillCurrent() && currentCookieIntent(platform, target.key)) {
      updateSetting(cookieIntentPatch(platform), 'webdav')
      await ensureWebDAVCookiePersistence()
    }
  }
  const compare = async (platform: WebDAVCookiePlatform, record: Awaited<ReturnType<typeof getRecord>>, local: CookieSide): Promise<CookieComparison> => {
    const remote = getRemoteWebDAVCookieState(platform, cloud, loggedOut)
    const LHash = cookieSideHash(local)
    const RHash = cookieSideHash(remote)
    const eligible = platform !== 'tx' || !publication || (publication.isCurrent() && local.kind === 'cookie' && local.entry.cookie === publication.cookie)
    const [L, R] = eligible && LHash !== RHash && local.kind !== 'native' && remote.kind !== 'native'
      ? await Promise.all([verify(platform, local, LHash), verify(platform, remote, RHash)]) : [local, remote]
    return { record, local, LHash, RHash, L, R }
  }
  for (const platform of options.onlyCookie ? [options.onlyCookie] : onlyQQ ? ['tx'] as const : WEBDAV_COOKIE_PLATFORMS) {
    if (!isCurrent()) throw changed()
    if (platform === 'tx' && yieldQQ()) continue
    const title = COOKIE_TITLES[platform]
    const id = 'cookies:' + platform
    const rawLocal = getRawWebDAVCookieState(platform, target.key)
    const localSnapshot = getLocalWebDAVCookieState(platform, target.key)
    const qqSnapshot = platform === 'tx' ? captureQQSession() : undefined
    const comparisonKey = qqSnapshot ? digest([rawLocal, qqSnapshot.version]) : rawLocal
    if (mode === 'resolve' && !choices[id]) { rows.push(...((await getRecord(target, id)).conflicts ?? [])); continue }
    const readComparison = async () => compare(platform, await getRecord(target, id), localSnapshot)
    const shared = platform === 'tx' && mode === 'sync' && !publication
    if (shared && round.qq?.raw !== comparisonKey) round.qq = { raw: comparisonKey, comparison: readComparison() }
    const { record, local, LHash, RHash, L, R } = await (shared ? round.qq!.comparison : readComparison())
    if (platform === 'tx' && yieldQQ()) continue
    if (platform === 'tx' && publication && (local.kind !== 'cookie' || local.entry.cookie !== publication.cookie || !publication.isCurrent())) {
      if (onlyQQ) throw changed()
      continue
    }
    const stillCurrent = () => isCurrent() && getRawWebDAVCookieState(platform, target.key) === rawLocal &&
      (platform !== 'tx' || (!yieldQQ() && (!publication || publication.isCurrent()) && captureQQSession().version === qqSnapshot!.version))
    if (!stillCurrent()) { failures.push(title + '：账号已变化'); continue }
    const migrate = current.kind === 'missing' && platform === 'tx' && publication && LHash === RHash &&
      local.kind === 'cookie'
    if (!preflight && !migrate && LHash === RHash && local.kind !== 'native' && local.kind !== 'invalid' && local.kind !== 'logout' &&
        record.local === LHash && record.remote === RHash && !record.conflicts?.length &&
        !currentCookieIntent(platform, target.key) && mode !== 'resolve') continue
    const fence = digest([LHash, RHash, record.local, record.remote, current.kind, local])
    const saveConflict = (conflicts: WebDAVConflictRow[]) =>
      record.fence === fence && JSON.stringify(record.conflicts ?? []) === JSON.stringify(conflicts)
        ? Promise.resolve() : saveRecord(target, { ...record, conflicts, fence }, id)
    if (migrate) {
      uploads.tx = await verify(platform, local, LHash)
      uploadRecords.push({ platform, hash: LHash, stillCurrent })
      continue
    }
    const intent = currentCookieIntent(platform, target.key)
    let direction = chooseCookieDirection(L, R, LHash, RHash, record, mode, intent?.kind === 'renewal' ? intent : undefined)
    if (preflight) qq = { direction, current, round, remoteHash: RHash, localProof: L.kind === 'cookie' ? L.proof : undefined }

    const candidateRows: WebDAVConflictRow[] = direction === 'conflict' ? [{
      id, title, local: describe(platform, L), remote: describe(platform, R),
      localMissing: !selectable(L), remoteMissing: !selectable(R),
    }] : []
    if (mode === 'resolve') {
      const selected = chooseCurrentRows(candidateRows, id, choices, record, fence)?.get(id)
      if (!selected) {
        await saveConflict(candidateRows)
        rows.push(...candidateRows)
        failures.push(title + '：内容已变化，请重新查看')
        continue
      }
      if (selected === 'local' && L.kind === 'logout' && !L.identity) {
        if (stillCurrent()) await saveRecord(target, sharedRecordComplete(LHash, RHash), id)
        continue
      }
      direction = selected === 'local' ? 'upload' : 'download'
      candidateRows.length = 0
    }
    if (((options.onlyCookie || (publication && onlyQQ && intent?.kind === 'renewal')) && direction === 'download') ||
        (mode === 'upload' && direction === 'download') ||
        (mode === 'download' && direction === 'upload')) direction = 'hold'
    if (mode === 'inspect' || candidateRows.length || direction === 'hold' || direction === 'unavailable') {
      await saveConflict(candidateRows)
      rows.push(...candidateRows)
      if (direction === 'unavailable') failures.push(title + '：暂无法验证，保留原登录')
      continue
    }
    try {
      if (direction === 'equal') {
        if (record.local !== LHash || record.remote !== RHash || record.conflicts?.length) {
          await ensureWebDAVCookiePersistence()
          if (!stillCurrent()) throw changed()
          await saveRecord(target, sharedRecordComplete(L.kind === 'logout' ? '' : LHash, RHash), id)
        }
        await settleIntent(platform, stillCurrent)
      } else if (direction === 'download' && selectable(R)) {
        const candidate = R
        const identity = L.kind === 'cookie' && L.proof?.status === 'valid' && L.entry.accountId ? L.entry : preflight?.identity
        const transitionCurrent = () => stillCurrent() || (isCurrent() &&
          (R.kind === 'logout' ? getLocalWebDAVCookieState(platform, target.key).kind === 'empty' :
            cookieSideHash(getLocalWebDAVCookieState(platform, target.key)) === RHash))
        const result = R.kind === 'logout'
          ? await applyWebDAVLogout(platform, transitionCurrent)
          : R.kind === 'cookie'
            ? await applyWebDAVCookieDownload(platform, R.entry, transitionCurrent, R.entry.accountId,
              preflight && candidate.kind === 'cookie' ? apply => preflight.commit(candidate.entry.cookie,
                !!identity && compareWebDAVCookieAccounts(identity, candidate.entry) === 'same', apply) : undefined, R.proof)
            : 'invalid'
        if (result !== 'saved') throw new WebDAVSyncFailure(result === 'stale' ? '账号已变化' : '凭证验证未通过，保留原登录')
        const next = getLocalWebDAVCookieState(platform, target.key)
        if (!isCurrent() || (R.kind === 'logout' ? next.kind !== 'empty' : cookieSideHash(next) !== RHash)) throw changed()
        // The recorded remote logout proves this device observed it; local state has no credentials.
        if (qq && R.kind === 'cookie') qq.adoptedProof = R.proof
        if (mode === 'resolve' && platform === 'tx' && R.kind === 'cookie' && R.proof?.status === 'valid')
          resolvedQQ = { snapshot: captureQQSession(), proof: R.proof, round, current }
        await saveRecord(target, sharedRecordComplete(R.kind === 'logout' ? '' : RHash, RHash), id)
        if (!preflight && current.kind === 'missing' && mode !== 'download' && R.kind === 'cookie') {
          uploads[platform] = R
          uploadRecords.push({ platform, hash: RHash, stillCurrent: () => isCurrent() && cookieSideHash(getLocalWebDAVCookieState(platform, target.key)) === RHash })
        }
      } else if (direction === 'upload' && selectable(L)) {
        if (preflight) {
          if (record.conflicts?.length) await saveConflict([])
          continue
        }
        uploads[platform] = L
        uploadRecords.push({ platform, hash: LHash, stillCurrent })
      }
    } catch (error) {
      if (platform !== 'tx' || !yieldQQ()) failures.push(title + '：' + safeWebDAVFailure(error))
    }
  }
  if (Object.keys(mobileDownload).length) {
    if (isCurrent() && getRevision() === revision) updateSetting(mobileDownload, 'webdav')
    else failures.push('手机凭证：本机配置已变化，未覆盖')
  }
  if (mode === 'download' && current.kind === 'missing' && !oldData && !legacyCookieMap) failures.push('云端未找到 Cookie 备份')
  const mobileChange = Object.entries(mobileUpload).some(([key, value]) => !objectRecord(cloud) || cloud[key] !== value)
  if (uploadRecords.length || mobileChange) {
    await ensureWebDAVCookiePersistence()
    if (yieldQQ() && uploads.tx) {
      delete uploads.tx
      const index = uploadRecords.findIndex(item => item.platform === 'tx')
      if (index >= 0) uploadRecords.splice(index, 1)
    }
    if (!uploadRecords.length && !mobileChange) return { rows, failures, qq, resolvedQQ }
    const ready = () => isCurrent() && uploadRecords.every(item => item.stillCurrent()) &&
      (!mobileChange || digest(mobileUpload) === digest(portableMobileCookieFields(settingState.setting)))
    if (!ready()) throw changed()
    const previous = parsed ? cloud : buildWebDAVCookieUpload(portableMobileCookieFields(cloud), projectWebDAVCookies(cloud))
    const uploaded: CookieEntries = {}
    const logout = objectRecord(loggedOut) ? { ...loggedOut } : {}
    for (const platform of WEBDAV_COOKIE_PLATFORMS) {
      const side = uploads[platform]
      if (side?.kind === 'cookie') { uploaded[platform] = side.entry; delete logout[platform] }
      else if (side?.kind === 'logout' && side.identity) logout[platform] = side.identity
    }
    const result = await writeTarget(target, JSON.stringify({
      ...parsed?.envelope, version: '3', lastModified: Date.now(), data: {
        ...parsed?.data, cookies: { ...buildWebDAVLogoutUpload(buildWebDAVCookieUpload(previous, uploaded), uploads), ...mobileUpload },
        loggedOut: logout,
      },
    }), current, ready, mode === 'upload')
    if (result !== 'written') {
      if (result === 'precondition_failed' && isCurrent()) await syncSharedCookies({ ...options, qq: publication ? { kind: 'publish', publication: { ...publication, round: undefined }, only: onlyQQ } : undefined, mode: 'inspect' })
      failures.push(failedWrite(result).message)
    } else {
      for (const { platform, hash, stillCurrent } of uploadRecords) {
        if (!stillCurrent()) continue
        const side = uploads[platform]
        if (mode === 'resolve' && platform === 'tx' && side?.kind === 'cookie' && side.proof?.status === 'valid')
          resolvedQQ = { snapshot: captureQQSession(), proof: side.proof, round, current }
        await saveRecord(target, sharedRecordComplete(uploads[platform]?.kind === 'logout' ? '' : hash, hash), 'cookies:' + platform)
        await settleIntent(platform, stillCurrent)
      }
      await recordFilePresent()
    }
  } else if (current.kind === 'present' && !fileRecord.remote && mode !== 'inspect') {
    await recordFilePresent()
  }
  return { rows, failures, qq, resolvedQQ }
}
