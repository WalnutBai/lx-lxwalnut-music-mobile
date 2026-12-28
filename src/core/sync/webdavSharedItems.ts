import { webDAVSyncLog } from '@/core/webdavMusic/logger'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import {
  applyWebDAVSourceDownload, buildWebDAVSourceUpload, getLocalWebDAVSources, sourceMapping, pairSources,
  prepareWebDAVSources, recoverLocalWebDAVSources, recoverWebDAVSources, WebDAVSourceScriptDamage, mergeWebDAVSources, sourceScriptDigests, sourceMappingComplete, withSourceDigests, type WebDAVSourceMapping,
} from './webdavSources'
import {
  applyWebDAVCookieDownload, applyWebDAVLogout, buildWebDAVCookieUpload, buildWebDAVLogoutUpload,
  chooseCookieDirection, compareWebDAVCookieAccounts, describeWebDAVCookie, ensureWebDAVCookiePersistence, getLocalWebDAVCookieState, getRawWebDAVCookieState,
  getRemoteWebDAVCookieState, projectWebDAVCookies, verifyCookieSide, WEBDAV_COOKIE_PLATFORMS,
  type CookieSide, type CookieEntries, type WebDAVCookiePlatform,
} from './webdavCookies'
import { commitWebDAVAccountRotation, type WebDAVCookieProof } from '@/core/platformAccount'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import { captureQQSession } from '@/utils/musicSdk/tx/qqSessionAccess'
import { cookieIntentPatch, currentCookieIntent, type WebDAVCookieIdentity } from './webdavCookieIntent'
import {
  canReuseSharedRead, chooseCurrentRows, decideSharedDirection, digest, getRecord, hadStoredSources, objectRecord, readTarget, safeWebDAVFailure,
  saveRecord, sharedRecordComplete, WebDAVSyncFailure, writeTarget, type SharedTarget,
  type WebDAVChoice, type WebDAVConflictRow, type WebDAVMode, type WebDAVSourceSummary,
} from './webdavSharedState'

type Options = {
  target: SharedTarget
  mode: WebDAVMode
  choices: Readonly<Record<string, WebDAVChoice>>
  isCurrent: () => boolean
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

export const syncSharedSources = async (options: Options, allowCloudRecovery = true): Promise<WebDAVConflictRow[]> => {
  const { target, choices, isCurrent, getRevision } = options
  let { mode } = options
  const record = await getRecord<SourceMappingState>(target)
  const pendingState = record.mapping && !Array.isArray(record.mapping) ? record.mapping : undefined
  const pending = pendingState?.pending
  const storedMapping = pendingState?.base ?? (Array.isArray(record.mapping) ? record.mapping : [])
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  const parsed = current.kind === 'present' ? parseEnvelope(current.body, '2') : undefined
  if (!isCurrent()) throw changed()
  const remote = parsed?.data
  const revision = getRevision()
  const expectStored = hadStoredSources(record.mapping)
  const readLocal = async () => prepareWebDAVSources(await getLocalWebDAVSources(expectStored))
  const stillCurrent = () => isCurrent() && revision === getRevision()
  const chose = (side: WebDAVChoice) => mode === 'resolve' && Object.entries(choices).some(([id, choice]) =>
    choice === side && (id === SOURCE || id.startsWith(SOURCE + ':')))
  let remoteData: ReturnType<typeof prepareWebDAVSources> | undefined
  try {
    remoteData = remote === undefined ? undefined : prepareWebDAVSources(remote)
  } catch (error) {
    if (!(error instanceof WebDAVSourceScriptDamage) || !allowCloudRecovery || pending || !storedMapping.length ||
        !(mode === 'sync' || mode === 'upload' || chose('local'))) throw error
    const source = await readLocal()
    const repaired = recoverWebDAVSources(remote, source, storedMapping, true)
    if (!repaired.repaired || !stillCurrent() || digest((await readLocal()).rows) !== digest(source.rows) || !stillCurrent()) throw changed()
    const result = await writeTarget(target, JSON.stringify({
      ...parsed!.envelope, version: '2', lastModified: Date.now(), data: repaired.data.backup,
    }), current, stillCurrent)
    if (result !== 'written') throw failedWrite(result)
    webDAVSyncLog.info(`event=source_repair status=complete side=remote count=${repaired.repaired}`)
    // Re-read after repair; conflict choices refer to the previous, damaged snapshot.
    return syncSharedSources({ ...options, mode: mode === 'resolve' ? 'inspect' : mode }, false)
  }
  const local = remoteData && !pending && storedMapping.length && (mode === 'sync' || mode === 'download' || chose('remote'))
    ? await recoverLocalWebDAVSources(await getLocalWebDAVSources(expectStored, true), remoteData, storedMapping, stillCurrent)
    : { data: await readLocal(), repaired: 0 }
  if (!stillCurrent()) throw changed()
  if (local.repaired) {
    webDAVSyncLog.info(`event=source_repair status=complete count=${local.repaired}`)
    // The old choices described a different snapshot; refresh them without replaying any.
    if (mode === 'resolve') mode = 'inspect'
  }
  const localData = local.data
  const L = localData.rows
  const R = remoteData?.rows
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
  webDAVSyncLog.info(`event=sync_plan status=planned domain=userApis mode=${mode} direction=${direction} upload=${upload} local_count=${L.length} cloud_count=${R?.length ?? 0}`)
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
  const completed = sharedRecordComplete(next, next, mapping)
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

export type CookieOutcome = { raw: string; remoteHash?: string; proof?: WebDAVCookieProof; conflict: boolean; deferredUpload?: boolean; read?: CookieRead }
export type CookiePublication = { isCurrent: () => boolean; proof?: WebDAVCookieProof; observedRemote?: string; read?: CookieRead }
type CookieOptions = Options & {
  legacy: SharedTarget
  onlyCookie?: WebDAVCookiePlatform
  preflight?: WebDAVCookiePlatform
  proof?: WebDAVCookieProof
  observedRemote?: string
  read?: CookieRead
  publications?: Partial<Record<WebDAVCookiePlatform, CookiePublication>>
  skip?: (platform: WebDAVCookiePlatform) => boolean
  defer?: (platform: WebDAVCookiePlatform) => boolean
  identity?: WebDAVCookieIdentity
  commit?: (cookie: string, sameAccount: boolean, apply: () => void) => void
}
const readCookieRound = async (options: CookieOptions) => {
  const { target, legacy, mode, isCurrent } = options
  const fileRecord = await getRecord(target)
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  const parsed = current.kind === 'present' ? parseEnvelope(current.body, '3') : undefined
  if (!isCurrent()) throw changed()
  if (!parsed && fileRecord.remote !== undefined) throw missing()
  const old = !parsed ? await readTarget(legacy, mode === 'resolve' || mode === 'inspect') : undefined
  const data = parsed?.data ?? (old?.kind === 'present' ? parseEnvelope(old.body).data : undefined)
  if (data && (('cookies' in data && !objectRecord(data.cookies)) ||
      (parsed && 'loggedOut' in data && !objectRecord(data.loggedOut)))) {
    throw new WebDAVSyncFailure('Cookie 备份格式无效')
  }
  const cloud = data?.cookies
  const loggedOut = parsed?.data.loggedOut
  return { fileRecord, current, parsed, cloud, loggedOut }
}
type CookieRead = Awaited<ReturnType<typeof readCookieRound>>
export const syncSharedCookies = async (options: CookieOptions) => {
  const { target, mode, choices, isCurrent, getRevision } = options
  const read = mode === 'sync' && options.read && canReuseSharedRead(target, options.read.current)
    ? options.read : await readCookieRound(options)
  const { fileRecord, current, parsed, cloud, loggedOut } = read
  const rows: WebDAVConflictRow[] = []
  const failures: string[] = []
  const revision = getRevision()
  const mobileUpload = mode === 'upload' ? portableMobileCookieFields(settingState.setting) : {}
  const mobileDownload = mode === 'download' ? portableMobileCookieFields(cloud) : {}
  const outcomes: Partial<Record<WebDAVCookiePlatform, CookieOutcome>> = {}
  const uploads: Partial<Record<WebDAVCookiePlatform, CookieSide>> = {}
  const uploadRecords: Array<{ platform: WebDAVCookiePlatform; hash: string; stillCurrent: () => boolean }> = []
  const proofMemo = new Map<string, Promise<CookieSide>>()
  const verify = (platform: WebDAVCookiePlatform, side: CookieSide) => {
    if (side.kind !== 'cookie') return Promise.resolve(side)
    const key = platform + ':' + cookieSideHash(side)
    let job = proofMemo.get(key)
    if (!job) {
      const supplied = options.publications?.[platform]?.proof ?? ((options.onlyCookie === platform || options.preflight === platform) ? options.proof : undefined)
      const proof = supplied?.status === 'valid' && supplied.cookie === side.entry.cookie ? supplied : undefined
      job = verifyCookieSide(platform, proof ? { ...side, proof } : side, isCurrent)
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
  for (const platform of options.preflight ? [options.preflight] : options.onlyCookie ? [options.onlyCookie] : WEBDAV_COOKIE_PLATFORMS) {
    if (!isCurrent()) throw changed()
    if (options.skip?.(platform)) continue
    const publication = options.publications?.[platform]
    if (publication && !publication.isCurrent()) continue
    const observedRemote = publication?.observedRemote ?? (options.onlyCookie === platform ? options.observedRemote : undefined)
    const title = COOKIE_TITLES[platform]
    const id = 'cookies:' + platform
    const rawLocal = getRawWebDAVCookieState(platform, target.key)
    const local = getLocalWebDAVCookieState(platform, target.key)
    const account = capturePlaylistAccount(platform)
    const qqVersion = platform === 'tx' ? captureQQSession().version : undefined
    const record = await getRecord(target, id)
    if (mode === 'resolve' && !choices[id]) { rows.push(...(record.conflicts ?? [])); continue }
    const remote = getRemoteWebDAVCookieState(platform, cloud, loggedOut)
    const LHash = cookieSideHash(local)
    const RHash = cookieSideHash(remote)
    // The local account/draft can change during an isolated network check without affecting other platforms.
    const stillCurrent = () => isCurrent() && !options.skip?.(platform) && (!publication || publication.isCurrent()) && isCurrentPlaylistAccount(account) &&
      (qqVersion === undefined || captureQQSession().version === qqVersion) && getRawWebDAVCookieState(platform, target.key) === rawLocal
    if (!stillCurrent()) { failures.push(title + '：账号已变化'); continue }
    if (!options.preflight && current.kind === 'present' && LHash === RHash && local.kind !== 'native' && local.kind !== 'invalid' && local.kind !== 'logout' &&
        record.local === LHash && record.remote === RHash && !record.conflicts?.length &&
        !currentCookieIntent(platform, target.key) && mode !== 'resolve') {
      outcomes[platform] = { raw: rawLocal, remoteHash: RHash, conflict: false, read }
      continue
    }
    const fence = digest([LHash, RHash, record.local, record.remote, current.kind, local])
    const saveConflict = (conflicts: WebDAVConflictRow[]) =>
      record.fence === fence && JSON.stringify(record.conflicts ?? []) === JSON.stringify(conflicts)
        ? Promise.resolve() : saveRecord(target, { ...record, conflicts, fence }, id)
    let L = local
    let R = remote
    const intent = currentCookieIntent(platform, target.key)
    // A completed preflight established the exact predecessor. Only the renewed local
    // credential needs verification; if the cloud changed, use the ordinary comparison.
    const observed = (mode === 'sync' || mode === 'inspect') && intent?.kind === 'renewal' &&
      intent.after === LHash && observedRemote !== undefined &&
      observedRemote === RHash && intent.observedRemote === RHash &&
      L.kind === 'cookie' && (R.kind === 'cookie' || R.kind === 'empty')
    if (LHash !== RHash && L.kind !== 'native' && R.kind !== 'native') {
      if (observed) {
        L = await verify(platform, local)
        if (platform === 'tx' && L.kind === 'cookie' && L.proof?.status === 'valid' &&
            !L.entry.accountId && intent.before === RHash) R = await verify(platform, remote)
      } else [L, R] = await Promise.all([verify(platform, local), verify(platform, remote)])
    }
    if (!stillCurrent()) { if (options.onlyCookie) throw changed(); failures.push(title + '：账号已变化'); continue }
    let direction = observed && L.kind === 'cookie' && L.proof?.status === 'valid' &&
      L.entry.accountId ? 'upload' as const :
      chooseCookieDirection(L, R, LHash, RHash, record, mode, intent?.kind === 'renewal' ? intent : undefined)
    const outcome: CookieOutcome = { raw: rawLocal, conflict: direction === 'conflict', read,
      proof: L.kind === 'cookie' ? L.proof ?? (options.proof?.status === 'valid' && options.proof.cookie === L.entry.cookie ? options.proof : undefined) : undefined }
    outcomes[platform] = outcome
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
        webDAVSyncLog.info(`event=cookie_plan status=planned platform=${platform} mode=resolve direction=keep_local_logout`)
        if (stillCurrent()) await saveRecord(target, sharedRecordComplete(LHash, RHash), id)
        continue
      }
      direction = selected === 'local' ? 'upload' : 'download'
      candidateRows.length = 0
    }
    if (((options.onlyCookie || (publication && intent?.kind === 'renewal')) && direction === 'download') ||
        (mode === 'upload' && direction === 'download') ||
        (mode === 'download' && direction === 'upload')) direction = 'hold'
    const identityRelation = L.kind === 'cookie' && R.kind === 'cookie' && L.proof?.status === 'valid' && R.proof?.status === 'valid'
      ? compareWebDAVCookieAccounts(L.entry, R.entry) : 'unknown'
    webDAVSyncLog.info(`event=cookie_plan status=planned platform=${platform} mode=${mode} direction=${direction} local_state=${L.kind} cloud_state=${R.kind} identity=${identityRelation}`)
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
        if (cookieSideHash(getLocalWebDAVCookieState(platform, target.key)) !== LHash && L.kind !== 'logout') throw changed()
        outcome.raw = getRawWebDAVCookieState(platform, target.key)
        outcome.remoteHash = RHash
        if (options.preflight && current.kind === 'missing' && L.kind === 'cookie') {
          const verified = await verify(platform, L)
          if (verified.kind === 'cookie' && verified.proof?.status === 'valid') {
            outcome.proof = verified.proof
            outcome.deferredUpload = true
          }
        }
        const migrate = cloud !== undefined && (mode === 'sync' || mode === 'upload') && !options.defer?.(platform)
        if ((options.onlyCookie || publication || migrate) && current.kind === 'missing' && L.kind === 'cookie' && !options.preflight) {
          const verified = await verify(platform, L)
          if (verified.kind === 'cookie' && verified.proof?.status === 'valid') {
            uploads[platform] = verified
            uploadRecords.push({platform, hash:LHash, stillCurrent: () => isCurrent() && cookieSideHash(getLocalWebDAVCookieState(platform, target.key)) === LHash})
          }
        }
      } else if (direction === 'download' && selectable(R)) {
        const transitionCurrent = () => stillCurrent() || (isCurrent() &&
          (R.kind === 'logout' ? getLocalWebDAVCookieState(platform, target.key).kind === 'empty' :
            cookieSideHash(getLocalWebDAVCookieState(platform, target.key)) === RHash))
        const identity = L.kind === 'cookie' && L.proof?.status === 'valid' && L.entry.accountId ? L.entry : options.identity
        const result = R.kind === 'logout'
          ? await applyWebDAVLogout(platform, transitionCurrent)
          : R.kind === 'cookie'
            ? await applyWebDAVCookieDownload(platform, R.entry, transitionCurrent, R.entry.accountId,
              apply => {
                const same = compareWebDAVCookieAccounts(identity, R.entry) === 'same'
                if (options.commit && options.preflight === platform) options.commit(R.entry.cookie, same, apply)
                else commitWebDAVAccountRotation(platform, R.entry.cookie, same, apply)
              }, R.proof)
            : 'invalid'
        if (result !== 'saved') throw new WebDAVSyncFailure(result === 'stale' ? '账号已变化' : '凭证验证未通过，保留原登录')
        const next = getLocalWebDAVCookieState(platform, target.key)
        if (!isCurrent() || (R.kind === 'logout' ? next.kind !== 'empty' : cookieSideHash(next) !== RHash)) throw changed()
        // The recorded remote logout proves this device observed it; local state has no credentials.
        await saveRecord(target, sharedRecordComplete(R.kind === 'logout' ? '' : RHash, RHash), id)
        if (!transitionCurrent()) throw changed()
        outcome.raw = getRawWebDAVCookieState(platform, target.key)
        outcome.proof = R.kind === 'cookie' ? R.proof : undefined
        outcome.remoteHash = RHash
        outcome.conflict = false
        if (current.kind === 'missing' && (options.preflight || options.defer?.(platform)) && R.kind === 'cookie') outcome.deferredUpload = true
        else if (current.kind === 'missing' && mode !== 'download' && R.kind === 'cookie') {
          uploads[platform] = R
          uploadRecords.push({ platform, hash: RHash, stillCurrent: () => isCurrent() && cookieSideHash(getLocalWebDAVCookieState(platform, target.key)) === RHash })
        }
      } else if (direction === 'upload' && selectable(L)) {
        if ((options.preflight || options.defer?.(platform)) && L.kind === 'cookie') {
          if (record.conflicts?.length) await saveConflict([])
          outcome.deferredUpload = true
          outcome.remoteHash = RHash
          continue
        }
        uploads[platform] = L
        uploadRecords.push({ platform, hash: LHash, stillCurrent })
      }
    } catch (error) {
      failures.push(title + '：' + safeWebDAVFailure(error))
    }
  }
  if (Object.keys(mobileDownload).length) {
    if (isCurrent() && getRevision() === revision) updateSetting(mobileDownload, 'webdav')
    else failures.push('手机凭证：本机配置已变化，未覆盖')
  }
  if (mode === 'download' && current.kind === 'missing' && cloud === undefined) failures.push('云端未找到 Cookie 备份')
  const mobileChange = Object.entries(mobileUpload).some(([key, value]) => !objectRecord(cloud) || cloud[key] !== value)
  if (uploadRecords.length || mobileChange) {
    await ensureWebDAVCookiePersistence()
    const ready = () => isCurrent() && uploadRecords.every(item => item.stillCurrent()) &&
      (!mobileChange || digest(mobileUpload) === digest(portableMobileCookieFields(settingState.setting)))
    if (!ready()) throw changed()
    const previous = parsed ? cloud : buildWebDAVCookieUpload(portableMobileCookieFields(cloud), projectWebDAVCookies(cloud))
    const uploaded: CookieEntries = {}
    const logout = objectRecord(loggedOut) ? { ...loggedOut } : {}
    for (const platform of options.preflight ? [options.preflight] : options.onlyCookie ? [options.onlyCookie] : WEBDAV_COOKIE_PLATFORMS) {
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
      if (result === 'precondition_failed' && isCurrent()) {
        const inspected = await syncSharedCookies({ ...options, read: undefined, mode: 'inspect' })
        for (const platform of Object.keys(inspected.outcomes) as WebDAVCookiePlatform[]) {
          const latest = inspected.outcomes[platform]
          if (latest?.raw === getRawWebDAVCookieState(platform, target.key)) outcomes[platform] = latest
        }
        rows.push(...inspected.rows)
      }
      failures.push(failedWrite(result).message)
    } else {
      for (const { platform, hash, stillCurrent } of uploadRecords) {
        if (!stillCurrent()) continue
        await saveRecord(target, sharedRecordComplete(uploads[platform]?.kind === 'logout' ? '' : hash, hash), 'cookies:' + platform)
        await settleIntent(platform, stillCurrent)
        const outcome = outcomes[platform]
        if (outcome && cookieSideHash(getLocalWebDAVCookieState(platform, target.key)) === hash) {
          outcome.raw = getRawWebDAVCookieState(platform, target.key)
          outcome.remoteHash = hash
          outcome.conflict = false
        }
      }
      if (!fileRecord.remote) await saveRecord(target, sharedRecordComplete('present', 'present'))
    }
  } else if (current.kind === 'present' && !fileRecord.remote && mode !== 'inspect') {
    await saveRecord(target, sharedRecordComplete('present', 'present'))
  }
  return { rows, failures, outcomes }
}
