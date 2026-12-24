import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import {
  applyWebDAVSourceDownload, buildWebDAVSourceUpload, getLocalWebDAVSources, sourceMapping, pairSources,
  prepareWebDAVSources, type WebDAVSourceMapping,
} from './webdavSources'
import {
  applyWebDAVCookieDownload, applyWebDAVLogout, buildWebDAVCookieUpload, buildWebDAVLogoutUpload,
  chooseCookieDirection, describeWebDAVCookie, ensureWebDAVCookiePersistence, getLocalWebDAVCookieState, getRawWebDAVCookieState,
  getRemoteWebDAVCookieState, projectWebDAVCookies, verifyCookieSide, WEBDAV_COOKIE_PLATFORMS,
  type CookieSide, type CookieEntries, type WebDAVCookiePlatform,
} from './webdavCookies'
import { cookieIntentPatch, currentCookieIntent } from './webdavCookieIntent'
import {
  chooseCurrentRows, decideSharedDirection, digest, getRecord, objectRecord, readTarget, safeWebDAVFailure,
  saveRecord, sharedRecordComplete, WebDAVSyncFailure, writeTarget, type SharedTarget,
  type WebDAVChoice, type WebDAVConflictRow, type WebDAVMode,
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

export const syncSharedSources = async (options: Options) => {
  const { target, legacy, mode, choices, isCurrent, getRevision } = options
  const record = await getRecord<WebDAVSourceMapping>(target)
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  const parsed = current.kind === 'present' ? parseEnvelope(current.body, '2') : undefined
  if (!isCurrent()) throw changed()
  const old = !parsed && record.remote === undefined ? await readTarget(legacy, mode === 'resolve') : undefined
  const oldSources = old?.kind === 'present' ? parseEnvelope(old.body).data.userApis : undefined
  const backupSources = !parsed && old && oldSources === undefined && isCurrent()
    ? (await options.readLegacyBackup?.())?.userApis : undefined
  const remote = parsed?.data ?? oldSources ?? backupSources
  const revision = getRevision()
  const local = await getLocalWebDAVSources()
  const localData = prepareWebDAVSources(local)
  const remoteData = remote === undefined ? undefined : prepareWebDAVSources(remote)
  const L = localData.rows
  const R = remoteData?.rows
  const pairs = R ? pairSources(L, R, record.mapping ?? []) : undefined
  if (!isCurrent() || getRevision() !== revision) throw changed()
  const hash = (entries: typeof L) => digest(entries.map(entry => entry.script))
  const LHash = hash(L)
  const RHash = R ? hash(R) : ''
  const fence = digest([L.map(x => x.id), R?.map(x => x.id), LHash, RHash, record.mapping?.map(({ localId, cloudId }) => ({ localId, cloudId }))])
  let direction = decideSharedDirection(record, !!R, LHash, RHash, L.length === 0)
  if (R && remote !== undefined && mode !== 'upload' && mode !== 'download' &&
      pairs?.ambiguous) direction = 'conflict'
  const ids = (list: typeof L) => new Set(list.map(item => item.script))
  const show = (list: typeof L, other: typeof L) => {
    const otherSet = ids(other)
    const changes = list.filter(item => !otherSet.has(item.script))
    return [`${list.length} 个音源`, ...changes.slice(0, 5).map(item => item.name)].join(' · ')
  }
  const rows: WebDAVConflictRow[] = direction === 'conflict' ? [{
    id: SOURCE, title: '自定义音源', local: show(L, R ?? []),
    remote: R ? show(R, L) : '云端文件不存在（可以用本地重建）', remoteMissing: R === undefined,
  }] : []
  if (mode === 'upload') direction = 'upload'
  else if (mode === 'download') direction = 'download'
  else if (mode === 'resolve') {
    const selected = chooseCurrentRows(rows, SOURCE, choices, record, fence)?.get(SOURCE)
    if (!selected) {
      await saveRecord(target, { ...record, conflicts: rows, fence })
      throw changed()
    }
    direction = selected === 'local' ? 'upload' : 'download'
  }
  if (mode === 'inspect' || direction === 'conflict') {
    if (record.fence !== fence || JSON.stringify(record.conflicts ?? []) !== JSON.stringify(rows))
      await saveRecord(target, { ...record, conflicts: rows, fence })
    return rows
  }
  let mapping = (record.mapping ?? []).map(({ localId, cloudId }) => ({ localId, cloudId }))
  let next = LHash
  const stillCurrent = () => isCurrent() && revision === getRevision()
  if (!stillCurrent()) throw changed()
  if (direction === 'download' && !R) throw missing()
  if (direction === 'download' && R && remote !== undefined) {
    mapping = LHash === RHash ? sourceMapping(L, pairs!)
      : await applyWebDAVSourceDownload(localData, remoteData!, pairs!, stillCurrent)
    next = RHash
  } else if (direction === 'equal' && R && remote !== undefined) {
    mapping = sourceMapping(L, pairs!)
  }
  const upload = (direction === 'upload' && (!parsed || LHash !== RHash)) ||
    (mode !== 'download' && current.kind === 'missing' && R !== undefined)
  if (upload) {
    if (!isCurrent()) throw changed()
    const input = await getLocalWebDAVSources()
    const actual = prepareWebDAVSources(input)
    if (hash(actual.rows) !== next || !stillCurrent()) throw changed()
    const previous = remoteData ?? prepareWebDAVSources({ list: [], scripts: {} })
    const actualPairs = pairSources(actual.rows, previous.rows, mapping)
    const built = buildWebDAVSourceUpload(actual, previous, actualPairs)
    const result = await writeTarget(target, JSON.stringify({
      ...parsed?.envelope, version: '2', lastModified: Date.now(), data: built.data,
    }), current, stillCurrent)
    if (result !== 'written') {
      if (result === 'precondition_failed' && isCurrent()) await syncSharedSources({ ...options, mode: 'inspect' })
      throw failedWrite(result)
    }
    mapping = built.mapping
  }
  if (!isCurrent()) throw changed()
  const completed = mode === 'download' && current.kind === 'missing' ? { mapping } : sharedRecordComplete(next, next, mapping)
  if (digest({ ...record, mapping: record.mapping?.map(({ localId, cloudId }) => ({ localId, cloudId })) }) !== digest(completed))
    await saveRecord(target, completed)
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

export const syncSharedCookies = async (options: Options) => {
  const { target, legacy, mode, choices, isCurrent, getRevision } = options
  const fileRecord = await getRecord(target)
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  const parsed = current.kind === 'present' ? parseEnvelope(current.body, '3') : undefined
  if (!isCurrent()) throw changed()
  if (!parsed && fileRecord.remote) throw missing()
  const old = !parsed ? await readTarget(legacy, mode === 'resolve' || mode === 'inspect') : undefined
  const oldData = old?.kind === 'present' ? parseEnvelope(old.body).data : undefined
  if (parsed && (('cookies' in parsed.data && !objectRecord(parsed.data.cookies)) ||
      ('loggedOut' in parsed.data && !objectRecord(parsed.data.loggedOut)))) {
    throw new WebDAVSyncFailure('Cookie 备份格式无效')
  }
  const legacyBackup = !parsed && old?.kind === 'missing' && isCurrent() ? await options.readLegacyBackup?.() : undefined
  const legacyCookieMap = legacyBackup?.cookies ?? (legacyBackup?.settings
    ? Object.fromEntries(Object.entries(legacyBackup.settings).filter(([key]) => [
      'common.tx_cookie', 'common.tx_cookie_source', 'common.wy_cookie', 'common.kg_cookie',
      'common.xiaomi_cookie', 'common.xiaomi_service_token', 'common.wy_serpapi_key',
    ].includes(key))) : undefined)
  const cloud = parsed?.data.cookies ?? oldData?.cookies ?? oldData ?? legacyCookieMap
  const loggedOut = parsed?.data.loggedOut
  const rows: WebDAVConflictRow[] = []
  const failures: string[] = []
  const revision = getRevision()
  const mobileUpload = mode === 'upload' ? portableMobileCookieFields(settingState.setting) : {}
  const mobileDownload = mode === 'download' ? portableMobileCookieFields(cloud) : {}
  const uploads: Partial<Record<WebDAVCookiePlatform, CookieSide>> = {}
  const uploadRecords: Array<{ platform: WebDAVCookiePlatform; hash: string; stillCurrent: () => boolean }> = []
  const proofMemo = new Map<string, Promise<CookieSide>>()
  const verify = (platform: WebDAVCookiePlatform, side: CookieSide) => {
    if (side.kind !== 'cookie') return Promise.resolve(side)
    const key = platform + ':' + cookieSideHash(side)
    let job = proofMemo.get(key)
    if (!job) {
      job = verifyCookieSide(platform, side)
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
  for (const platform of WEBDAV_COOKIE_PLATFORMS) {
    if (!isCurrent()) throw changed()
    const title = COOKIE_TITLES[platform]
    const id = 'cookies:' + platform
    const record = await getRecord(target, id)
    if (mode === 'resolve' && !choices[id]) { rows.push(...(record.conflicts ?? [])); continue }
    const rawLocal = getRawWebDAVCookieState(platform, target.key)
    const local = getLocalWebDAVCookieState(platform, target.key)
    const remote = getRemoteWebDAVCookieState(platform, cloud, loggedOut)
    const LHash = cookieSideHash(local)
    const RHash = cookieSideHash(remote)
    // The local account/draft can change during an isolated network check without affecting other platforms.
    const stillCurrent = () => isCurrent() && getRawWebDAVCookieState(platform, target.key) === rawLocal
    if (LHash === RHash && local.kind !== 'native' && local.kind !== 'invalid' && local.kind !== 'logout' &&
        record.local === LHash && record.remote === RHash && !record.conflicts?.length &&
        !currentCookieIntent(platform, target.key) && mode !== 'resolve') continue
    const fence = digest([LHash, RHash, record.local, record.remote, current.kind, local])
    const saveConflict = (conflicts: WebDAVConflictRow[]) =>
      record.fence === fence && JSON.stringify(record.conflicts ?? []) === JSON.stringify(conflicts)
        ? Promise.resolve() : saveRecord(target, { ...record, conflicts, fence }, id)
    let L = local
    let R = remote
    if (LHash !== RHash && L.kind !== 'native' && R.kind !== 'native') {
      ;[L, R] = await Promise.all([verify(platform, local), verify(platform, remote)])
    }
    if (!stillCurrent()) { failures.push(title + '：账号已变化'); continue }
    let direction = chooseCookieDirection(L, R, LHash, RHash, record, mode)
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
    if ((mode === 'upload' && direction === 'download') ||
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
        const transitionCurrent = () => stillCurrent() || (isCurrent() &&
          (R.kind === 'logout' ? getLocalWebDAVCookieState(platform, target.key).kind === 'empty' :
            cookieSideHash(getLocalWebDAVCookieState(platform, target.key)) === RHash))
        const result = R.kind === 'logout'
          ? await applyWebDAVLogout(platform, transitionCurrent)
          : R.kind === 'cookie'
            ? await applyWebDAVCookieDownload(platform, R.entry, transitionCurrent, R.entry.accountId, undefined, R.proof)
            : 'invalid'
        if (result !== 'saved') throw new WebDAVSyncFailure(result === 'stale' ? '账号已变化' : '凭证验证未通过，保留原登录')
        const next = getLocalWebDAVCookieState(platform, target.key)
        if (!isCurrent() || (R.kind === 'logout' ? next.kind !== 'empty' : cookieSideHash(next) !== RHash)) throw changed()
        // The recorded remote logout proves this device observed it; local state has no credentials.
        await saveRecord(target, sharedRecordComplete(R.kind === 'logout' ? '' : RHash, RHash), id)
        if (current.kind === 'missing' && mode !== 'download' && R.kind === 'cookie') {
          uploads[platform] = R
          uploadRecords.push({ platform, hash: RHash, stillCurrent: () => isCurrent() && cookieSideHash(getLocalWebDAVCookieState(platform, target.key)) === RHash })
        }
      } else if (direction === 'upload' && selectable(L)) {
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
  if (mode === 'download' && current.kind === 'missing' && !oldData && !legacyCookieMap) failures.push('云端未找到 Cookie 备份')
  const mobileChange = Object.entries(mobileUpload).some(([key, value]) => !objectRecord(cloud) || cloud[key] !== value)
  if (uploadRecords.length || mobileChange) {
    await ensureWebDAVCookiePersistence()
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
    }), current, ready)
    if (result !== 'written') {
      if (result === 'precondition_failed' && isCurrent()) await syncSharedCookies({ ...options, mode: 'inspect' })
      failures.push(failedWrite(result).message)
    } else {
      for (const { platform, hash, stillCurrent } of uploadRecords) {
        if (!stillCurrent()) continue
        await saveRecord(target, sharedRecordComplete(uploads[platform]?.kind === 'logout' ? '' : hash, hash), 'cookies:' + platform)
        await settleIntent(platform, stillCurrent)
      }
      if (!fileRecord.remote) await saveRecord(target, sharedRecordComplete('present', 'present'))
    }
  } else if (current.kind === 'present' && !fileRecord.remote && mode !== 'inspect') {
    await saveRecord(target, sharedRecordComplete('present', 'present'))
  }
  return { rows, failures }
}
