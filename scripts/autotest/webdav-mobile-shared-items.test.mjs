import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const base = new URL('../../src/', import.meta.url)
const key = platform => 'common.' + platform + '_cookie'
const qq = (value, id = '1234567', dates = '') => 'uin=' + id + '; qqmusic_key=' + value +
  '; psrf_qqopenid=fixture-open; psrf_qqaccess_token=fixture-access; psrf_qqrefresh_token=fixture-refresh' + dates
const wy = (value, id = '3456789') => 'MUSIC_U=' + value + '; uid=' + id
const kg = (value, id = '2345678') => 'userid=' + id + '; token=' + value
const identity = { accountId: '1234567', accountKind: 'qq' }
const srcKey = 'common.tx_cookie_source'

function fixture() {
  const state = {
    remote: {}, loggedOut: {}, puts: 0, gets: 0, qqDirectionCalls: 0, installs: [], calls: [], failures: new Map(),
    identities: new Map(), revision: 0, missing: false, legacy: undefined, afterInstall: undefined, failPersistence: false,
    settings: { [key('tx')]: '', [key('wy')]: '', [key('kg')]: '', [srcKey]: '',
      'sync.webdav.syncCookies': true, 'sync.webdav.autoSync': true, 'sync.webdav.url': 'fixture', 'sync.webdav.path': '/fixture/',
    },
  }
  const saved = new Map()
  const env={app_event:new EventEmitter(),state_event:new EventEmitter()}
  const getAccount=p=>({source:p,cookie:state.settings[key(p)],version:state.revision})

  const modules = new Map()
  let target, legacy
  const updateSetting = (values, origin) => { assert.equal(origin, 'webdav'); Object.assign(state.settings, values) }
  const mocks = {
    '@/core/webdavMusic/logger': { webDAVSyncLog: { info() {}, warn() {}, error() {} } },
    'react-native':{AppState:{currentState:'active',addEventListener(){}}},
    'react-native-background-timer':{setTimeout(){},clearTimeout(){}},
    '@/utils/tools':{confirmDialog:async()=>true,toast(){}},
    '@/utils/common':{debounce:fn=>fn},
    '@/core/playDetailProfile':{playDetailProfileShadowKeys:new Set()},
    './syncHelpers':{webdavSettingDomain:()=>undefined},
    './webdavOrdinarySync':{}, './webdavStats':{}, './webdavReadiness':{isWebDAVLocalDataReady:()=>true},
    './webdavPlaylistSync':{},
    '@/core/platformPlaylistSession':{capturePlaylistAccount:getAccount,isCurrentPlaylistAccount:a=>a.version===state.revision},

    'crypto-js': require('crypto-js'),
    'crypto-js/sha256': value => { state.scriptHashes = (state.scriptHashes ?? 0) + 1; return require('crypto-js/sha256')(value) },
    'node-forge': { md: { sha256: { create: () => {
      const hash = createHash('sha256')
      return { update(data) { hash.update(data); return this }, digest() { return { toHex: () => hash.digest('hex') } } }
    } } } },
    '@/store/setting/state': { setting: state.settings },
    '@/store/setting/action': { flushSetting: async () => {
      if (state.failPersistence) throw new Error('fixture persist failed')
    } },
    '@/core/common': { updateSetting },
    '@/utils/log': {},
    './utils/crypto': {}, '@/utils/request': {},
    './qqAuthRequest': { postQQAuth: async () => ({
      statusCode: 200,
      body: { code: 0, req_0: { code: 0, data: state.renewReply } },
    }) },
    '@/plugins/storage': {
      getData: async id => { await state.onGetData?.(id); return saved.get(id) },
      saveData: async (id, value) => { state.saves = (state.saves ?? 0) + 1; saved.set(id, structuredClone(value)) },
    },
    '@/utils/webdav': {
      readSharedFile: async path => {
        state.paths = [...(state.paths ?? []),path]
        if (path === legacy.path) {
          state.legacyReads=(state.legacyReads??0)+1; await state.onLegacy?.()
          return state.legacy === undefined ? {kind:'missing'} : {kind:'present',body:JSON.stringify({version:'2',data:state.legacy})}
        }
        if (path === target.path) state.gets++
        return path.endsWith('/user_apis.json') && state.sourceRemote ? { kind:'present', body:JSON.stringify({version:'2', data:state.sourceRemote}), etag:'sources' } : path === target.path && !state.missing
        ? { kind: 'present', body: JSON.stringify({ version: '3', data: { cookies: state.remote, loggedOut: state.loggedOut, extension: 1 } }), etag: 'v1' }
        : { kind: 'missing' }
      },
      writeSharedFile: async (path, body, _current, isCurrent) => {
        if (path.endsWith('/user_apis.json')) {
          assert.ok(await isCurrent())
          state.sourceRemote = JSON.parse(body).data
          state.sourcePuts = (state.sourcePuts ?? 0) + 1
          await state.afterSourcePut?.()
          return { kind:'written', current:{kind:'present',body} }
        }
        assert.equal(path, target.path)
        if (isCurrent) assert.equal(await isCurrent(), true)
        state.puts++
        if (state.failPut) throw Error('fixture offline')
        if (state.beforePut?.()) return { kind: 'precondition_failed' }
        const { data } = JSON.parse(body)
        if (!state.missing) assert.equal(data.extension, 1)
        state.remote = data.cookies
        state.loggedOut = data.loggedOut
        state.missing = false
        return { kind: 'written', current: { kind: 'present', body } }
      },
    },
    '@/utils/musicSdk/tx/qqSessionAccess': { captureQQSession: () => ({ cookie: state.settings[key('tx')], version:state.revision, accountVersion:state.revision }) },
    '@/core/platformAccount': {
      commitWebDAVAccountRotation:(_platform,_cookie,_same,apply)=>apply(),
      verifyWebDAVCookieCandidate: async (platform, cookie) => {
        state.calls.push([platform, cookie])
        await state.onVerify?.(platform, cookie)
        const error = state.failures.get(cookie)
        if (error) return { status: error }
        const id = /(?:uin|userid|uid)=([0-9]+)/.exec(cookie)?.[1]
        return { status: 'valid', cookie, profile: state.identities.get(cookie) ?? { userId: id, verifiedAccountId: id } }
      },
      installValidatedWebDAVCookie: async (platform, cookie, current, _id, commit, proof) => {
        assert.equal(proof.status, 'valid')
        assert.equal(proof.cookie, cookie)
        if (!current()) return 'stale'
        state.installs.push(platform)
        const apply = () => updateSetting({ [key(platform)]: cookie, ...(platform === 'tx' ? { [srcKey]: 'web' } : {}),
          ...load('core/sync/webdavCookieIntent.ts').cookieIntentPatch(platform) }, 'webdav')
        if (commit) commit(apply); else apply()
        state.afterInstall?.(platform)
        return current() ? 'saved' : 'stale'
      },
      clearManualPlatformCookie: async (platform, _callback, remote, current) => {
        assert.equal(remote, true)
        if (!current()) return 'stale'
        state.installs.push('logout:' + platform)
        updateSetting({ [key(platform)]: '', ...(platform === 'tx' ? { [srcKey]: '' } : {}),
          ...load('core/sync/webdavCookieIntent.ts').cookieIntentPatch(platform) }, 'webdav')
        return 'saved'
      },
    },
    '@/core/userApi': {
      getUserApiBackupSnapshot: async () => state.sourceLocal,
      applySyncedUserApis: async data => { state.sourceLocal = data; state.sourceInstalls = (state.sourceInstalls ?? 0) + 1; await state.afterSourceInstall?.() },
    },
  }
  function load(id) {
    if (Object.hasOwn(mocks, id)) return mocks[id]
    const paths = {
      './webdavCookies': 'core/sync/webdavCookies.ts',
      './webdavSharedItems':'core/sync/webdavSharedItems.ts',
      './webdavSources': 'core/sync/webdavSources.ts',
      './webdavPlaylistMerge': 'core/sync/webdavPlaylistMerge.ts',
      './webdavSharedState': 'core/sync/webdavSharedState.ts',
      './webdavCookieIntent': 'core/sync/webdavCookieIntent.ts',
      '@/utils/musicSdk/tx/qqCookie': 'utils/musicSdk/tx/qqCookie.ts',
      './qqCookie': 'utils/musicSdk/tx/qqCookie.ts',
      './qqTrackIdentity': 'utils/musicSdk/tx/qqTrackIdentity.ts',
      '@/utils/cookie': 'utils/cookie.ts',
    }
    id = paths[id] ?? id
    if (modules.has(id)) return modules.get(id)
    let src = readFileSync(new URL(id, base), 'utf8')
    if(id==='core/sync/webdavSync.ts') src+='\nexport {cookieRound as testCookieRound, renewalOwners as testOwners}'
    const compilation = ts.transpileModule(src, { reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    })
    assert.deepEqual(compilation.diagnostics, [])
    const exports = {}
    modules.set(id, exports)
    new Function('require', 'exports', 'global', compilation.outputText)(load, exports, env)
    if (id === 'core/sync/webdavCookies.ts') {
      const choose = exports.chooseCookieDirection
      exports.chooseCookieDirection = (...args) => {
        if ([args[0], args[1]].some(side => side.kind === 'cookie' && side.entry.cookie.includes('qqmusic_key='))) state.qqDirectionCalls++
        return choose(...args)
      }
    }
    return exports
  }
  const { contentTarget } = load('core/sync/webdavSharedState.ts')
  target = contentTarget(state.settings, 'cookies.json')
  legacy = contentTarget(state.settings, 'accounts.json')
  const api = load('core/sync/webdavSharedItems.ts')
  const scheduler=load('core/sync/webdavSync.ts')
  const round=(options)=>scheduler.testCookieRound(options,'')
  const owner=()=>scheduler.testOwners.get('tx')
  return {
    state, saved, target,
    renew: raw => load('utils/musicSdk/tx/login.ts').requestQQCredentialRenewal(raw),
    runSources: (mode = 'sync', choices = {}) => api.syncSharedSources({ target:contentTarget(state.settings,'user_apis.json'), mode, choices, isCurrent:()=>true,getRevision:()=>state.revision }),
    setIntent: (platform, intent) => Object.assign(state.settings, load('core/sync/webdavCookieIntent.ts').cookieIntentPatch(platform, intent)),
    rotate(platform, before, after, observedRemote) {
      const patch = load('core/sync/webdavCookieIntent.ts').renewalCookieIntentPatch(platform, before, after, observedRemote)
      Object.assign(state.settings, patch, { [key(platform)]: after })
    },
    hash(platform, cookie) {
      const { getRemoteWebDAVCookieState } = load('core/sync/webdavCookies.ts')
      return api.cookieSideHash(getRemoteWebDAVCookieState(platform, { [key(platform)]: cookie, [srcKey]: 'web' }))
    },
    scoped: (platform, extra = {}) => api.syncSharedCookies({
      target, legacy, mode: 'sync', choices: {}, onlyCookie: platform, isCurrent: () => true, getRevision: () => state.revision, ...extra,
    }),
    preflight: (platform, extra = {}) => api.syncSharedCookies({
      target, legacy, mode: 'sync', choices: {}, preflight: platform, isCurrent: () => true, getRevision: () => state.revision, ...extra,
    }),
    local: (platform, cookie) => { state.settings[key(platform)] = cookie; if (platform === 'tx') state.settings[srcKey] = 'web' },
    claim: (current = () => true) => {
      const value={current,ready:false};scheduler.testOwners.set('tx',value)
      return ()=>{if(owner()===value)scheduler.testOwners.delete('tx')}
    },
    run: async (mode = 'sync', choices = {}, qq) => {
      const pub=qq?.kind==='publish'?qq.publication:undefined
      const scoped=pub&&qq.only
      const pre=qq?.kind==='preflight'
      const guard=()=>!pub||(pub.isCurrent()&&state.settings[key('tx')]===pub.cookie)
      const result=await round({
        target,legacy,mode,choices,isCurrent:()=>scoped?guard():true,getRevision:()=>state.revision,
        preflight:pre?'tx':undefined,commit:pre?qq.commit:undefined,identity:pre?qq.identity:undefined,
        onlyCookie:scoped?'tx':undefined,proof:scoped?pub.proof:undefined,read:scoped?pub.round:undefined,
        observedRemote:scoped?pub.observedRemote:undefined,
        publications:pub&&!scoped?{tx:{...pub,isCurrent:guard}}:undefined,
        skip:!pre&&!pub&&mode==='sync'?p=>p==='tx'&&!!owner()?.ready&&owner().current():undefined,
        defer:!pre&&!pub&&mode==='sync'?p=>p==='tx'&&!!owner()?.current():undefined,
      })
      if(pre&&owner())owner().ready=true
      return result
    },
  }
}

test('C01 equal Cookie bytes make no profile lookup or upload; independent platforms share one conditional PUT', async () => {
  const f = fixture()
  f.local('tx', qq('old')); f.local('wy', wy('old'))
  f.state.remote = { [key('tx')]: qq('old'), [srcKey]: 'web', [key('wy')]: wy('old'), extension: 'opaque' }
  await f.run()
  assert.equal(f.state.qqDirectionCalls, 1)
  await f.run()
  assert.equal(f.state.qqDirectionCalls, 1, 'unchanged QQ skips redundant direction calculation')
  assert.equal(f.state.puts, 0)
  assert.equal(f.state.calls.length, 0)
  f.local('tx', qq('new')); f.local('wy', wy('new'))
  await f.run()
  assert.equal(f.state.puts, 1)
  assert.equal(f.state.remote.extension, 'opaque')
  assert.equal(f.state.remote[key('tx')], qq('new'))
  assert.equal(f.state.remote[key('wy')], wy('new'))
  assert.equal(f.state.calls.length, 4)
  await f.run()
  assert.equal(f.state.puts, 1)
  assert.equal(f.state.calls.length, 4)
})

test('C02 ordinary empty fills in either direction; active QQ native login remains local', async () => {
  const f = fixture()
  f.local('tx', 'uin=1234567; qqmusic_key=native; refresh_key=fixture'); f.state.settings[srcKey] = 'native'
  f.state.remote = { [key('tx')]: qq('web'), [key('wy')]: wy('remote') }
  f.local('kg', kg('local'))
  assert.deepEqual((await f.run()).rows, [])
  assert.deepEqual(f.state.installs, ['wy'])
  assert.equal(f.state.settings[key('tx')].includes('refresh_key='), true)
  assert.equal(f.state.settings[key('wy')], wy('remote'))
  assert.equal(f.state.remote[key('kg')], kg('local'))
  assert.deepEqual(f.state.calls.map(x => x[0]), ['wy', 'kg'])
})

test('C03 use valid side; invalid/unknown never silently replaces active login; both invalid do not prompt', async () => {
  const f = fixture()
  f.local('wy', wy('bad')); f.state.failures.set(wy('bad'), 'invalid')
  f.state.remote[key('wy')] = wy('valid')
  assert.deepEqual((await f.run()).rows, [])
  assert.equal(f.state.settings[key('wy')], wy('valid'))
  f.local('kg', kg('valid')); f.state.remote[key('kg')] = kg('bad')
  f.state.failures.set(kg('bad'), 'invalid')
  await f.run()
  assert.equal(f.state.remote[key('kg')], kg('valid'))
  f.local('wy', wy('bad')); f.state.remote[key('wy')] = wy('bad2')
  f.state.failures.set(wy('bad2'), 'invalid')
  assert.deepEqual((await f.run()).rows, [])
  f.state.failures.set(wy('bad2'), 'unavailable')
  assert.match((await f.run()).failures[0], /暂无法验证/)
  assert.equal(f.state.settings[key('wy')], wy('bad'))
})

test('C04 later genuine music-key expiry wins even when issued earlier; first sync follows same rule', async () => {
  const f = fixture()
  f.local('tx', qq('newer-issued', '1234567', '; psrf_musickey_createtime=1800000000; keyExpiresIn=100'))
  const laterExpiry = qq('older-issued', '1234567', '; psrf_musickey_createtime=1799999990; key_expires_in=1000')
  f.state.remote[key('tx')] = laterExpiry
  assert.deepEqual((await f.run()).rows, [])
  assert.equal(f.state.settings[key('tx')], laterExpiry)
  assert.equal(f.state.calls.length, 2)
})

test('QQ response with lifetime but no issue timestamp cannot win a conflict by a fast device clock', async () => {
  const f = fixture()
  const original = qq('base', '1234567', '; psrf_musickey_createtime=1700000000; keyExpiresIn=259200')
  f.local('tx', original)
  f.state.remote[key('tx')] = original
  await f.run()
  f.state.renewReply = { musickey: 'local-key', keyExpiresIn: 259200 }
  const clock = Date.now
  let renewed
  try {
    Date.now = () => 1700518400000
    renewed = await f.renew(original)
  } finally { Date.now = clock }
  assert.equal(renewed.result, 'ok')
  assert.doesNotMatch(renewed.cookie, /psrf_musickey_(?:createtime|expiresat)=/i)
  const cloud = qq('cloud-key', '1234567', '; psrf_musickey_createtime=1700086400; psrf_musickey_expiresat=1700345600')
  f.local('tx', renewed.cookie)
  f.state.remote[key('tx')] = cloud
  const result = await f.run()
  assert.deepEqual(result.rows, [])
  assert.equal(f.state.settings[key('tx')], cloud)
  assert.equal(f.state.puts, 0)
  assert.equal(f.state.remote[key('tx')], cloud)
})

test('C05 unknown expiry uses common record; otherwise use valid cloud Cookie for the verified same account', async () => {
  for (const [platform, cookie] of [['tx', qq], ['wy', wy], ['kg', kg]]) {
    const f = fixture()
    f.local(platform, cookie('local'))
    f.state.remote[key(platform)] = cookie('remote')
    assert.deepEqual((await f.run()).rows, [])
    assert.equal(f.state.settings[key(platform)], cookie('remote'))
    assert.equal(f.state.puts, 0)
    f.local(platform, cookie('local-new'))
    assert.deepEqual((await f.run()).rows, [])
    assert.equal(f.state.remote[key(platform)], cookie('local-new'))
    f.local(platform, cookie('local-again'))
    f.state.remote[key(platform)] = cookie('remote-again')
    assert.deepEqual((await f.run()).rows, [])
    assert.equal(f.state.settings[key(platform)], cookie('remote-again'))
    assert.equal(f.state.puts, 1)
  }
})

test('C06 different accounts cannot auto replace, stale choices not replayed; other platform proceeds', async () => {
  const f = fixture()
  f.local('tx', qq('local'))
  f.state.remote[key('tx')] = qq('first', '7654321')
  f.state.remote[key('wy')] = wy('other')
  assert.equal((await f.run()).rows[0].id, 'cookies:tx')
  assert.equal(f.state.settings[key('wy')], wy('other'))
  f.state.remote[key('tx')] = qq('changed', '1111111')
  const result = await f.run('resolve', { 'cookies:tx': 'remote' })
  assert.equal(result.rows[0].id, 'cookies:tx')
  assert.equal(f.state.settings[key('tx')], qq('local'))
})

test('C09 explicit same-account logout survives an offline sync and preserves other account', async () => {
  const f = fixture()
  f.local('tx', qq('old')); f.state.remote[key('tx')] = qq('old')
  await f.run()
  f.local('tx', ''); f.setIntent('tx', { kind: 'logout', ...identity })
  f.state.failPersistence = true
  await assert.rejects(f.run(), /persist failed/)
  assert.equal(f.state.remote[key('tx')], qq('old'))
  f.state.failPersistence = false
  await f.run()
  assert.equal(f.state.remote[key('tx')], undefined)
  assert.deepEqual(f.state.loggedOut.tx, identity)
  const puts = f.state.puts
  await f.run()
  assert.equal(f.state.puts, puts)
  // A device that was still using the same account consumes the marker and does not publish empty.
  const other = fixture()
  other.local('tx', qq('renewed'))
  other.state.loggedOut.tx = identity
  await other.run()
  assert.equal(other.state.settings[key('tx')], '')
  assert.deepEqual(other.state.installs, ['logout:tx'])
  assert.equal(other.state.puts, 0)
  const different = fixture()
  different.local('tx', ''); different.setIntent('tx', { kind: 'logout', ...identity })
  different.state.remote[key('tx')] = qq('other', '7654321')
  assert.equal((await different.run()).rows[0].id, 'cookies:tx')
  assert.equal(different.state.puts, 0)
})

test('offline logout wins when the same account renews before the next sync', async () => {
  const f = fixture()
  f.local('tx', qq('old'))
  f.state.remote[key('tx')] = qq('old')
  await f.run()
  f.local('tx', '')
  f.setIntent('tx', { kind: 'logout', ...identity })
  f.state.remote[key('tx')] = qq('renewed')
  assert.deepEqual((await f.run()).rows, [])
  assert.equal(f.state.remote[key('tx')], undefined)
  assert.deepEqual(f.state.loggedOut.tx, identity)
  await f.run()
  assert.equal(f.state.puts, 1)
})

test('C10 explicit same-account relogin conflicts with an unseen logout; observed marker permits new login', async () => {
  const f = fixture()
  f.local('tx', qq('new')); f.setIntent('tx', { kind: 'login' })
  f.state.loggedOut.tx = identity
  assert.equal((await f.run()).rows[0].id, 'cookies:tx')
  await f.run('resolve', { 'cookies:tx': 'remote' })
  assert.equal(f.state.settings[key('tx')], '')
  f.local('tx', qq('relogin')); f.setIntent('tx', { kind: 'login' })
  assert.deepEqual((await f.run()).rows, [])
  assert.equal(f.state.remote[key('tx')], qq('relogin'))
  assert.equal(f.state.loggedOut.tx, undefined)
})

test('legacy confirmed first migration fills empty and writes canonical once; post-migration missing stays missing', async () => {
  const f = fixture()
  f.state.missing = true; f.state.legacy = { cookies: { [key('wy')]: wy('legacy') } }
  await f.run()
  assert.equal(f.state.settings[key('wy')], wy('legacy'))
  assert.equal(f.state.remote[key('wy')], wy('legacy'))
  assert.equal(f.state.puts, 1)
  f.state.missing = true
  await assert.rejects(f.run(), /未找到/)
  assert.equal(f.state.puts, 1)
})

test('legacy migration never copies native QQ while another platform uploads', async () => {
  const f = fixture()
  f.state.missing = true; f.state.legacy = { cookies: {
    [key('tx')]: 'uin=1234567; qqmusic_key=native; refresh_key=fixture',
    [key('wy')]: wy('legacy')
  } }
  f.local('kg', kg('local'))
  await f.run()
  assert.equal(f.state.puts, 1)
  assert.equal(f.state.remote[key('tx')], undefined)
  assert.equal(f.state.remote[key('wy')], wy('legacy'))
  assert.equal(f.state.remote[key('kg')], kg('local'))
})

test('explicit mobile-only credentials backup and restore do not participate in automatic sync', async () => {
  const f = fixture()
  f.state.settings['common.xiaomi_cookie'] = 'fixture-local'
  f.state.settings['common.wy_serpapi_key'] = 'fixture-serp'
  f.state.remote['common.xiaomi_service_token'] = 'fixture-kept'
  await f.run()
  assert.equal(f.state.puts, 0)
  await f.run('upload')
  assert.equal(f.state.puts, 1)
  assert.equal(f.state.remote['common.xiaomi_cookie'], 'fixture-local')
  assert.equal(f.state.remote['common.xiaomi_service_token'], 'fixture-kept')
  delete f.state.settings['common.xiaomi_cookie']
  await f.run()
  assert.equal(f.state.settings['common.xiaomi_cookie'], undefined)
  await f.run('download')
  assert.equal(f.state.settings['common.xiaomi_cookie'], 'fixture-local')
})

test('a user replacement during remote candidate installation does not record synchronized', async () => {
  const f = fixture()
  f.local('tx', qq('old')); f.state.remote[key('tx')] = qq('old')
  await f.run()
  f.state.remote[key('tx')] = qq('cloud')
  f.state.afterInstall = () => { f.local('tx', qq('user', '9876543')); f.state.revision++ }
  assert.match((await f.run()).failures[0], /账号已变化/)
  f.state.afterInstall = undefined
  assert.equal((await f.run()).rows[0].id, 'cookies:tx')
  assert.equal(f.state.settings[key('tx')], qq('user', '9876543'))
})

test('matching Cookie bytes not recorded until local persistence succeeds', async () => {
  const f = fixture()
  f.local('tx', qq('same')); f.state.remote[key('tx')] = qq('same')
  f.state.failPersistence = true
  assert.match((await f.run()).failures[0], /读取、验证或保存失败/)
  f.state.failPersistence = false
  f.state.remote[key('tx')] = qq('different')
  assert.deepEqual((await f.run()).rows, [])
  assert.equal(f.state.settings[key('tx')], qq('different'))
  assert.equal(f.state.puts, 0)
})


test('unknown-identity explicit logout does not refill itself or erase cloud; local choice is remembered', async () => {
  const f = fixture()
  f.setIntent('tx', { kind: 'logout' })
  f.state.remote[key('tx')] = qq('other')
  assert.equal((await f.run()).rows[0].id, 'cookies:tx')
  assert.equal(f.state.settings[key('tx')], '')
  assert.equal(f.state.puts, 0)
  await f.run('resolve', { 'cookies:tx': 'local' })
  assert.deepEqual((await f.run()).rows, [])
  assert.equal(f.state.remote[key('tx')], qq('other'))
  f.state.remote[key('tx')] = qq('changed')
  assert.equal((await f.run()).rows[0].id, 'cookies:tx')
  await f.run('resolve', { 'cookies:tx': 'remote' })
  assert.equal(f.state.settings[key('tx')], qq('changed'))
})

test('C06 verified nonnumeric WeChat accounts display distinguishable masked conflict identities', async () => {
  const f = fixture()
  const a = 'wxuin=wx001; qm_keyst=W_Xfixture-private-a'
  const b = 'wxuin=wx002; qm_keyst=W_Xfixture-private-b'
  f.local('tx', a)
  f.state.remote[key('tx')] = b
  f.state.identities.set(a, { name: 'Alice', verifiedAccountId: 'wx-000001' })
  f.state.identities.set(b, { name: 'Bob', verifiedAccountId: 'wx-000002' })
  const row = (await f.run()).rows[0]
  assert.match(row.local, /微信登录.*Alice.*0001/)
  assert.match(row.remote, /微信登录.*Bob.*0002/)
  assert.notEqual(row.local, row.remote)
  assert.ok(!JSON.stringify(row).includes('fixture-private'))
  assert.ok(!JSON.stringify(row).includes('wx-00000'))
})

test('unchanged Cookie conflicts, hold and unavailable do not save duplicate records but validate again', async () => {
  for (const kind of ['conflict', 'invalid', 'unavailable', 'native']) {
    const f = fixture()
    const local = kind === 'native' ? 'uin=1234567; qqmusic_key=native; refresh_key=fixture' : qq('local')
    const remote = qq('remote', '9876543')
    f.local('tx', local)
    f.state.remote[key('tx')] = remote
    if (kind === 'invalid') { f.state.failures.set(local, 'invalid'); f.state.failures.set(remote, 'invalid') }
    if (kind === 'unavailable') f.state.failures.set(remote, 'unavailable')
    await f.run()
    const saves = f.state.saves
    const calls = f.state.calls.length
    await f.run()
    assert.equal(f.state.saves, saves, kind)
    assert.equal(f.state.calls.length - calls, kind === 'native' ? 0 : 2, kind)
  }
})

test('same source scripts preserve cross-device mapping without digest recomputation or repeated record write', async () => {
  const f = fixture()
  const body = '/* @name Test */\nlet value = 1'
  f.state.sourceLocal = { list:[{id:'user_api_local',name:'local'}], scripts:{user_api_local:body} }
  f.state.sourceRemote = { list:[{id:'cloud',name:'cloud'}], scripts:{cloud:body} }
  await f.runSources()
  const [id, record] = [...f.saved.entries()][0]
  // A legacy mapping is enriched once, then the unchanged round reuses it.
  assert.match(record.mapping[0].digest, /^[a-f0-9]{64}$/)
  f.saved.set(id, {...record,mapping:record.mapping.map(row=>({...row,digest:'old'}))})
  await f.runSources()
  const saves = f.state.saves
  const scriptHashes = f.state.scriptHashes
  await f.runSources()
  assert.equal(f.state.saves,saves)
  assert.equal(f.state.scriptHashes,scriptHashes)
  assert.equal(f.state.sourcePuts??0,0)
  assert.equal(f.state.sourceInstalls??0,0)
  f.state.sourceLocal.scripts.user_api_local = body + '2'
  await f.runSources()
  assert.equal(f.state.sourceRemote.scripts.cloud,body+'2')
  assert.equal(f.state.scriptHashes,scriptHashes + 1)
  assert.equal(f.state.sourcePuts,1)
  assert.match(f.saved.get(id).mapping[0].digest, /^[a-f0-9]{64}$/)
})

const sourceBody = value => `/* @name Test */\nlet value = '${value}'`
const sourceBackup = entries => ({
  list: entries.map(([id, , type, name]) => ({ id, name: name ?? id, ...(type ? { type } : {}) })),
  scripts: Object.fromEntries(entries.map(([id, value, type]) => [id, type === 'musicfree' ? value : sourceBody(value)])),
})
const sharedSourceValues = backup => backup.list.filter(row => row.type !== 'musicfree').map(row =>
  backup.scripts[row.id].match(/let value = '(.*)'/)[1])

test('S01 saved L↔C pair survives missing side: unchanged deletion propagates while other independent changes merge', async () => {
  const f = fixture()
  f.state.sourceLocal = sourceBackup([['user_api_a','A'], ['user_api_b','B']])
  f.state.sourceRemote = sourceBackup([['cloud_a','A'], ['cloud_b','B'], ['private','opaque','musicfree']])
  await f.runSources()
  f.state.sourceLocal = sourceBackup([['user_api_a','A'], ['user_api_b','B'], ['user_api_d','D']])
  f.state.sourceRemote = sourceBackup([['cloud_b','B'], ['cloud_e','E'], ['private','opaque','musicfree']])
  assert.deepEqual(await f.runSources(), [])
  assert.deepEqual(sharedSourceValues(f.state.sourceLocal), ['B','E','D'])
  assert.deepEqual(sharedSourceValues(f.state.sourceRemote), ['B','E','D'])
  assert.equal(f.state.sourceLocal.list[0].id, 'user_api_b')
  assert.equal(f.state.sourceRemote.scripts.private, 'opaque')
  assert.equal(f.state.sourceRemote.scripts.cloud_a, undefined)
  const puts = f.state.sourcePuts
  const saves = f.state.saves
  await f.runSources()
  assert.equal(f.state.sourcePuts, puts)
  assert.equal(f.state.saves, saves)
})

test('S01 delete vs edit on the same saved pair conflicts only on that script and preserves unrelated additions', async () => {
  const f = fixture()
  f.state.sourceLocal = sourceBackup([['user_api_a','A'], ['user_api_b','B']])
  f.state.sourceRemote = sourceBackup([['cloud_a','A'], ['cloud_b','B']])
  await f.runSources()
  f.state.sourceLocal = sourceBackup([['user_api_a','A edited'], ['user_api_b','B'], ['user_api_d','D']])
  f.state.sourceRemote = sourceBackup([['cloud_b','B'], ['cloud_e','E']])
  const rows = await f.runSources()
  assert.equal(rows.length, 1)
  assert.match(rows[0].title, /user_api_a/)
  assert.equal(rows[0].remote, '删除此音源')
  assert.equal(rows[0].remoteMissing, undefined)
  assert.equal(f.state.sourcePuts??0, 0)
  await f.runSources('resolve', { [rows[0].id]: 'local' })
  assert.deepEqual(sharedSourceValues(f.state.sourceLocal), ['A edited','B','E','D'])
  assert.deepEqual(sharedSourceValues(f.state.sourceRemote), ['A edited','B','E','D'])
  assert.equal(f.state.sourceRemote.scripts.cloud_a, sourceBody('A edited'))
  assert.equal(f.state.sourceLocal.scripts.user_api_a, sourceBody('A edited'))
})

test('S02 divergent edits of same known script, stale choice and distinct same-name additions', async () => {
  const f = fixture()
  f.state.sourceLocal = sourceBackup([['user_api_a','A']])
  f.state.sourceRemote = sourceBackup([['cloud_a','A']])
  await f.runSources()
  f.state.sourceLocal = sourceBackup([['user_api_a','A left'], ['user_api_x','X',undefined,'same']])
  f.state.sourceRemote = sourceBackup([['cloud_a','A right'], ['cloud_y','Y',undefined,'same']])
  const rows = await f.runSources()
  assert.equal(rows.length, 1)
  assert.notEqual(rows[0].local, rows[0].remote)
  f.state.sourceRemote.scripts.cloud_a = sourceBody('A changed again')
  await assert.rejects(f.runSources('resolve', { [rows[0].id]: 'local' }), /已变化/)
  assert.equal(f.state.sourcePuts??0, 0)
  const fresh = await f.runSources()
  await f.runSources('resolve', { [fresh[0].id]: 'remote' })
  assert.deepEqual(sharedSourceValues(f.state.sourceLocal), ['A changed again','Y','X'])
  assert.deepEqual(sharedSourceValues(f.state.sourceRemote), ['A changed again','Y','X'])
})

test('S02 order by shared IDs: concurrent incompatible reorder prompts once, chosen core order preserves both new sources', async () => {
  const f = fixture()
  f.state.sourceLocal = sourceBackup([['user_api_a','A'], ['user_api_b','B'], ['user_api_c','C']])
  f.state.sourceRemote = sourceBackup([['cloud_a','A'], ['cloud_b','B'], ['cloud_c','C']])
  await f.runSources()
  f.state.sourceLocal = sourceBackup([['user_api_b','B'], ['user_api_a','A'], ['user_api_c','C'], ['user_api_d','D']])
  f.state.sourceRemote = sourceBackup([['cloud_c','C'], ['cloud_a','A'], ['cloud_b','B'], ['cloud_e','E']])
  const rows = await f.runSources()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, '自定义音源顺序')
  await f.runSources('resolve', { [rows[0].id]: 'remote' })
  assert.deepEqual(sharedSourceValues(f.state.sourceRemote), ['C','A','B','E','D'])
  assert.deepEqual(sharedSourceValues(f.state.sourceLocal), ['C','A','B','E','D'])
  assert.deepEqual(f.state.sourceLocal.list.slice(0,3).map(row => row.id), ['user_api_c','user_api_a','user_api_b'])
})

test('S02 mapped same-script duplicates use IDs for reordering, and a known ID occupied by a private row is never overwritten', async () => {
  const f = fixture()
  f.state.sourceLocal = sourceBackup([['user_api_a','A'], ['user_api_b','A']])
  f.state.sourceRemote = sourceBackup([['user_api_a','A'], ['user_api_b','A']])
  await f.runSources()
  f.state.sourceLocal = sourceBackup([['user_api_b','A'], ['user_api_a','A']])
  await f.runSources()
  assert.deepEqual(f.state.sourceRemote.list.map(row => row.id), ['user_api_b','user_api_a'])
  f.state.sourceLocal = sourceBackup([['user_api_b','A'], ['user_api_a','changed']])
  f.state.sourceRemote = sourceBackup([['user_api_b','A'], ['user_api_a','private opaque','musicfree']])
  const rows = await f.runSources()
  assert.equal(rows.length, 1)
  await f.runSources('resolve', { [rows[0].id]: 'local' })
  assert.equal(f.state.sourceRemote.scripts.user_api_a, 'private opaque')
  assert.deepEqual(sharedSourceValues(f.state.sourceRemote), ['A','changed'])
  assert.equal(f.state.sourceLocal.scripts.user_api_a, sourceBody('changed'))
})

test('S02 first differing sources are selected as a whole and cloud-file deletion never reads an old alias', async () => {
  const f = fixture()
  f.state.sourceLocal = sourceBackup([['user_api_a','A',undefined,'峪溪 · 沉音']])
  f.state.sourceRemote = sourceBackup([['cloud_b','B',undefined,'Alpha · 音源']])
  const rows = await f.runSources()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 'userApis')
  assert.equal(rows[0].local.kind, 'sources')
  assert.equal(rows[0].local.count, 1)
  assert.equal(rows[0].remote.count, 1)
  assert.match(rows[0].local.examples[0], /^峪溪 · 沉音 \([a-f0-9]{8}\)$/)
  assert.match(rows[0].remote.examples[0], /^Alpha · 音源 \([a-f0-9]{8}\)$/)
  await f.runSources('resolve', { userApis: 'local' })
  assert.deepEqual(sharedSourceValues(f.state.sourceRemote), ['A'])
  f.state.sourceRemote = undefined
  const missing = await f.runSources()
  assert.equal(missing[0].remoteMissing, true)
  await assert.rejects(f.runSources('download'), /未找到/)
})

test('manual source upload/download remains explicitly directional even if both changes could auto-merge', async () => {
  for (const mode of ['upload', 'download']) {
    const f = fixture()
    f.state.sourceLocal = sourceBackup([['user_api_a','A']])
    f.state.sourceRemote = sourceBackup([['cloud_a','A']])
    await f.runSources()
    f.state.sourceLocal = sourceBackup([['user_api_a','A'], ['user_api_x','X']])
    f.state.sourceRemote = sourceBackup([['cloud_a','A'], ['cloud_y','Y']])
    await f.runSources(mode)
    const expected = ['A', mode === 'upload' ? 'X' : 'Y']
    assert.deepEqual(sharedSourceValues(f.state.sourceLocal), expected)
    assert.deepEqual(sharedSourceValues(f.state.sourceRemote), expected)
  }
})

test('source merge upload succeeds while user deletes a newly added source: receipt makes next round honor deletion', async () => {
  for (const lostResponse of [false, true]) {
    const f = fixture()
    f.state.sourceLocal = sourceBackup([['user_api_a','A']])
    f.state.sourceRemote = sourceBackup([['cloud_a','A']])
    await f.runSources()
    f.state.sourceLocal = sourceBackup([['user_api_a','A'], ['user_api_x','X']])
    f.state.sourceRemote = sourceBackup([['cloud_a','A'], ['cloud_y','Y']])
    f.state.afterSourcePut = () => {
      f.state.sourceLocal = sourceBackup([['user_api_a','A']])
      f.state.revision++
      if (lostResponse) throw new Error('response lost')
    }
    await assert.rejects(f.runSources())
    assert.deepEqual(sharedSourceValues(f.state.sourceRemote), ['A','Y','X'])
    assert.deepEqual(sharedSourceValues(f.state.sourceLocal), ['A'])
    const [recordKey, unfinished] = [...f.saved.entries()][0]
    assert.equal(unfinished.mapping.pending.confirmed ?? false, !lostResponse)
    f.state.afterSourcePut = undefined
    assert.deepEqual(await f.runSources(), [])
    assert.deepEqual(sharedSourceValues(f.state.sourceRemote), ['A','Y'])
    assert.deepEqual(sharedSourceValues(f.state.sourceLocal), ['A','Y'])
    assert.ok(Array.isArray(f.saved.get(recordKey).mapping))
    assert.equal(f.saved.get(recordKey).local, f.saved.get(recordKey).remote)
  }
})

test('source merge unknown PUT outcome with changed cloud content, and ambiguous interrupted apply, never guesses deletions', async () => {
  for (const midApply of [false, true]) {
    const f = fixture()
    f.state.sourceLocal = sourceBackup([['user_api_a','A']])
    f.state.sourceRemote = sourceBackup([['cloud_a','A']])
    await f.runSources()
    f.state.sourceLocal = sourceBackup([['user_api_a','A'], ['user_api_x','X']])
    f.state.sourceRemote = sourceBackup([['cloud_a','A'], ['cloud_y','Y']])
    if (midApply) f.state.afterSourceInstall = () => {
      f.state.sourceLocal = sourceBackup([['user_api_a','A'], ['user_api_x','X']])
      f.state.revision++
      throw new Error('interrupted apply')
    }
    else f.state.afterSourcePut = () => {
      f.state.sourceRemote = sourceBackup([['cloud_a','A'], ['cloud_z','Z']])
      throw new Error('unknown PUT')
    }
    await assert.rejects(f.runSources())
    const local = structuredClone(f.state.sourceLocal)
    const remote = structuredClone(f.state.sourceRemote)
    const puts = f.state.sourcePuts
    const installs = f.state.sourceInstalls
    f.state.afterSourcePut = undefined
    f.state.afterSourceInstall = undefined
    const rows = await f.runSources()
    assert.equal(rows.length, 1)
    assert.equal(rows[0].id, 'userApis')
    assert.match(rows[0].hint, /上次同步未完成/)
    assert.deepEqual(f.state.sourceLocal, local)
    assert.deepEqual(f.state.sourceRemote, remote)
    assert.equal(f.state.sourcePuts, puts)
    assert.equal(f.state.sourceInstalls, installs)
  }
})

const preflight = (commit = () => assert.fail('unexpected adoption'), identity) => ({kind:'preflight',commit,identity})
const publication = (cookie, round, isCurrent = () => true, only = true, observedRemote) => ({ kind:'publish', only,
  publication:{cookie, round, isCurrent, observedRemote, proof:{status:'valid',cookie,profile:{verifiedAccountId:'1234567'}}} })

test('Q01 verified newer QQ cloud candidate installs once before renewal', async () => {
  const f = fixture()
  f.local('tx',qq('old','1234567','; psrf_musickey_expiresat=1800000000'))
  f.state.remote[key('tx')] = qq('new','1234567','; psrf_musickey_expiresat=1800010000')
  f.state.remote[key('wy')] = wy('untouched')
  let count=0
  const result = await f.run('sync',{},preflight((_cookie,same,apply)=>{assert.equal(same,true);count++;apply()}))
  assert.equal(result.outcomes.tx.proof.status,'valid')
  assert.equal(count,1)
  assert.equal(result.outcomes.tx.proof.cookie,f.state.remote[key('tx')])
  assert.equal(f.state.gets,1)
  assert.equal(f.state.puts,0)
  assert.equal(f.state.calls.length,2)
})

test('Q02 overlapping ordinary local upload yields QQ to its renewal owner; one GET, one PUT, two old candidate validations', async () => {
  for (const first of ['normal','renew']) {
    const f=fixture()
    const local=qq('local','1234567','; psrf_musickey_expiresat=1800020000')
    const remote=qq('cloud','1234567','; psrf_musickey_expiresat=1800000000')
    f.local('tx',local)
    f.state.remote[key('tx')]=remote
    let enter, release
    const entered=new Promise(resolve=>{enter=resolve})
    const hold=new Promise(resolve=>{release=resolve})
    f.state.onVerify=async()=>{enter();await hold}
    let normal, renew, finish
    if(first==='normal') { normal=f.run();await entered;finish=f.claim();renew=f.run('sync',{},preflight()) }
    else { finish=f.claim();renew=f.run('sync',{},preflight());await entered;normal=f.run() }
    await new Promise(setImmediate)
    release()
    const [plan]=await Promise.all([renew,normal])
    assert.equal(plan.outcomes.tx.deferredUpload,true)
    assert.equal(f.state.puts,0,'old credential never uploaded')
    assert.equal(f.state.gets,1)
    assert.equal(f.state.calls.length,2)
    assert.equal(f.state.qqDirectionCalls, 1, 'only the preflight owner plans QQ')
    const renewed=qq('renewed','1234567','; psrf_musickey_expiresat=1800030000')
    f.rotate('tx',local,renewed,plan.outcomes.tx.remoteHash);finish()
    await f.run('sync',{},publication(renewed,plan.outcomes.tx.read,()=>true,true,plan.outcomes.tx.remoteHash))
    assert.equal(f.state.puts,1)
    assert.equal(f.state.gets,1)
    assert.equal(f.state.calls.length,2)
    assert.equal(f.state.remote[key('tx')],renewed)
    assert.equal(f.state.qqDirectionCalls, 1, 'known predecessor publication skips repeated direction calculation')
  }
})

test('normal sync continues independent WY upload while renewal owns QQ', async () => {
  const f=fixture()
  f.local('tx',qq('local','1234567','; psrf_musickey_expiresat=1800020000'))
  f.state.remote[key('tx')]=qq('cloud','1234567','; psrf_musickey_expiresat=1800000000')
  f.local('wy',wy('local-wy'))
  const finish=f.claim()
  const plan=await f.run('sync',{},preflight())
  await f.run()
  assert.equal(f.state.puts,1)
  assert.equal(f.state.remote[key('wy')],wy('local-wy'))
  assert.match(f.state.remote[key('tx')],/qqmusic_key=cloud/)
  finish()
  const renewed=qq('renewed','1234567','; psrf_musickey_expiresat=1800030000')
  f.local('tx',renewed)
  await f.run('sync',{},publication(renewed))
  assert.equal(f.state.puts,2)
  assert.equal(f.state.remote[key('wy')],wy('local-wy'))
  assert.equal(f.state.remote[key('tx')],renewed)
})

test('overlap conflict computes and persists QQ decision once', async()=>{
  const f=fixture()
  f.local('tx',qq('local'));f.state.remote[key('tx')]=qq('other','9876543')
  let enter,release
  const entered=new Promise(r=>{enter=r}),hold=new Promise(r=>{release=r})
  f.state.onVerify=async()=>{enter();await hold}
  const normal=f.run();await entered
  const finish=f.claim(),renew=f.run('sync',{},preflight())
  await new Promise(setImmediate);release()
  const [result]=await Promise.all([renew,normal]);finish()
  assert.equal(result.outcomes.tx.conflict,true)
  assert.equal(f.state.gets,1)
  assert.equal(f.state.calls.length,2)
  assert.equal(f.state.puts,0)
  const saved=f.state.saves
  await f.run()
  assert.equal(f.state.saves,saved)
})

test('stale QQ publication cannot touch replacement or skip ordinary WY work',async()=>{
  const f=fixture();const cookie=qq('new')
  f.local('tx',qq('switched','9876543'));f.local('wy',wy('local'))
  await assert.rejects(f.run('sync',{},publication(cookie)),/已变化/)
  assert.equal(f.state.calls.length,0)
  await f.run('sync',{},publication(cookie,undefined,()=>false,false))
  assert.equal(f.state.remote[key('wy')],wy('local'))
  assert.equal(f.state.remote[key('tx')],undefined)
})

test('historical exact identity is only used for lineage after invalid credential',async()=>{
  for(const accountId of ['1234567','9876543']){
    const f=fixture();f.local('tx',qq('expired'));f.state.remote[key('tx')]=qq('usable')
    f.state.failures.set(qq('expired'),'invalid')
    let same
    const result=await f.run('sync',{},preflight((_cookie,value,apply)=>{same=value;apply()},{accountId,accountKind:'qq'}))
    assert.equal(result.outcomes.tx.proof.status,'valid');assert.equal(same,accountId==='1234567')
    assert.equal(f.state.calls.length,2)
  }
})

test('publication generation fence prevents stale equal raw bytes after remote verification',async()=>{
  const f=fixture();const local=qq('new','1234567','; psrf_musickey_expiresat=1800020000')
  f.local('tx',local);f.state.remote[key('tx')]=qq('old')
  let current=true
  f.state.onVerify=async()=>{current=false}
  await assert.rejects(f.run('sync',{},publication(local,undefined,()=>current)),/已变化/)
  assert.equal(f.state.puts,0)
})

test('conflict resolution returns exact selected proof without another profile request',async()=>{
  const f=fixture();const remote=qq('new','9876543')
  f.local('tx',qq('old'));f.state.remote[key('tx')]=remote
  await f.run()
  const before=f.state.calls.length
  const result=await f.run('resolve',{'cookies:tx':'remote'})
  assert.equal(f.state.settings[key('tx')],remote)
  assert.equal(result.outcomes.tx.proof.cookie,remote)
  assert.equal(f.state.calls.length-before,2)
})

test('stale renewal ownership never drops newer valid, switched or logged-out ordinary account edits',async()=>{
  for(const action of ['same','different','logout']){
    const f=fixture()
    const old=qq('old','1234567','; psrf_musickey_expiresat=1800010000')
    const remote=qq('cloud','1234567','; psrf_musickey_expiresat=1800000000')
    const latest=qq('latest',action==='different'?'9876543':'1234567','; psrf_musickey_expiresat=1800030000')
    f.local('tx',old);f.state.remote[key('tx')]=remote
    let current=true,enter,release
    const entered=new Promise(r=>{enter=r}),hold=new Promise(r=>{release=r})
    f.state.onVerify=async(_platform,cookie)=>{if(cookie===old){enter();await hold}}
    const finish=f.claim(()=>current)
    const renew=f.run('sync',{},preflight())
    await entered
    current=false
    if(action==='logout'){f.local('tx','');f.setIntent('tx',{kind:'logout',accountId:'1234567',accountKind:'qq'})}
    else f.local('tx',latest)
    const ordinary=f.run();release();await renew;finish();const result=await ordinary
    if(action==='same') assert.equal(f.state.remote[key('tx')],latest)
    else if(action==='different'){assert.equal(f.state.remote[key('tx')],remote);assert.equal(result.rows[0].id,'cookies:tx')}
    else {assert.equal(f.state.remote[key('tx')],undefined);assert.equal(f.state.loggedOut.tx.accountId,'1234567')}
    assert.equal(f.state.puts,action==='different'?0:1)
  }
})

test('overlapping first migration reads old backup once and publishes exact verified adopted key to canonical file',async()=>{
  const f=fixture()
  const old=qq('old','1234567','; psrf_musickey_expiresat=1800000000')
  const adopted=qq('new','1234567','; psrf_musickey_expiresat=1800010000')
  f.local('tx',old);f.state.missing=true
  f.state.legacy={cookies:{[key('tx')]:adopted,[srcKey]:'web'}}
  let enter,release
  const entered=new Promise(r=>{enter=r}),hold=new Promise(r=>{release=r})
  f.state.onLegacy=async()=>{enter();await hold}
  const finish=f.claim()
  const renew=f.run('sync',{},preflight((_cookie,_same,apply)=>apply()))
  await entered
  const normal=f.run();await new Promise(setImmediate);release()
  const [plan]=await Promise.all([renew,normal]);finish()
  assert.equal(plan.outcomes.tx.proof.status,'valid')
  assert.equal(f.state.legacyReads,1)
  assert.equal(f.state.gets,1)
  assert.equal(f.state.calls.length,2)
  await f.run('sync',{},publication(adopted,plan.outcomes.tx.read))
  assert.equal(f.state.puts,1)
  assert.equal(f.state.gets,1)
  assert.equal(f.state.legacyReads,1)
  assert.equal(f.state.calls.length,2)
  assert.equal(f.state.remote[key('tx')],adopted)
})

test('ordinary Cookie comparison never publishes an account read after its snapshot changed',async()=>{
  const f=fixture()
  const A=qq('A','1234567'), B=qq('B','9876543')
  f.local('tx',A)
  let changed=false
  f.state.onGetData=async id=>{if(id.endsWith('_cookies:tx')&&!changed){changed=true;f.local('tx',B)}}
  f.state.onVerify=async(_platform,cookie)=>{if(cookie===B)f.local('tx',A)}
  await f.run()
  assert.equal(f.state.puts,0)
  assert.notEqual(f.state.remote[key('tx')],B)
})

test('renewal writes the exact same-account predecessor once, even without baseline or expiry, and leaves other platforms alone', async () => {
  for (const [platform, old, next] of [['wy',wy('old'),wy('new')],['tx',qq('old'),qq('new')]]) {
    const f = fixture()
    f.local(platform, old)
    f.local('kg', kg('local'))
    f.state.remote = { [key(platform)]:old, [srcKey]:'web', [key('kg')]:kg('cloud'), extension:'opaque' }
    f.rotate(platform,old,next)
    const result = await f.scoped(platform)
    assert.deepEqual(result.failures, [])
    assert.equal(f.state.puts,1)
    assert.equal(f.state.remote[key(platform)],next)
    assert.equal(f.state.remote[key('kg')],kg('cloud'))
    assert.equal(f.state.settings[key('kg')],kg('local'))
    assert.deepEqual(f.state.installs, [])
    assert.deepEqual(f.state.settings['sync.webdav.cookieIntents'], {})
  }
})

test('failed renewal PUT retains the local token and persisted intent; ordinary retry publishes instead of downloading the predecessor', async () => {
  const f=fixture()
  const old=wy('old'), next=wy('new')
  f.local('wy',old)
  f.state.remote = { [key('wy')]:old }
  f.rotate('wy',old,next)
  f.state.failPut=true
  await assert.rejects(f.scoped('wy'), /offline/)
  assert.equal(f.state.settings[key('wy')],next)
  assert.equal(Object.values(f.state.settings['sync.webdav.cookieIntents'])[0].kind,'renewal')
  f.state.failPut=false
  await f.run()
  assert.equal(f.state.remote[key('wy')],next)
  assert.deepEqual(f.state.installs,[])
  assert.equal(f.state.puts,2)
  assert.deepEqual(f.state.settings['sync.webdav.cookieIntents'],{})
})

test('observed older remote key is safe to replace, but an intervening cloud rotation is never overwritten by an ambiguous renewal', async () => {
  for (const changed of [false,true]) {
    const f=fixture()
    const old=qq('local-old'), cloud=qq('cloud-old'), next=qq('renewed')
    f.local('tx',old)
    f.state.remote = {[key('tx')]:changed?qq('other-device'):cloud,[srcKey]:'web'}
    f.rotate('tx',old,next,f.hash('tx',cloud))
    await f.scoped('tx')
    assert.equal(f.state.puts,changed?0:1)
    assert.equal(f.state.settings[key('tx')],next)
    if(changed) {
      await f.run()
      assert.equal(f.state.settings[key('tx')],qq('other-device'))
    } else assert.equal(f.state.remote[key('tx')],next)
  }
})

test('renewal never writes over a different verified account or a same-account cloud logout', async () => {
  for (const logout of [false,true]) {
    const f=fixture()
    const old=wy('old'), next=wy('new')
    f.local('wy',old)
    f.state.remote = logout?{}:{[key('wy')]:wy('other','9999999')}
    if(logout) f.state.loggedOut={wy:{accountId:'3456789'}}
    f.rotate('wy',old,next)
    const result=await f.scoped('wy')
    assert.equal(f.state.puts,0)
    assert.deepEqual(f.state.installs,[])
    assert.equal(f.state.settings[key('wy')],next)
    assert.equal(result.rows.length,logout?0:1)
    if(logout) { await f.run(); assert.equal(f.state.settings[key('wy')],'') }
  }
})

test('a 412 during renewal rereads cloud and never overwrites a concurrently renewed account', async () => {
  const f=fixture()
  const old=wy('old'), next=wy('new'), concurrent=wy('concurrent')
  f.local('wy',old)
  f.state.remote={[key('wy')]:old}
  f.rotate('wy',old,next)
  f.state.beforePut=()=>{ f.state.remote[key('wy')]=concurrent; return true }
  const result=await f.scoped('wy')
  assert.equal(result.failures.length,1)
  assert.equal(f.state.puts,1)
  assert.equal(f.state.remote[key('wy')],concurrent)
  assert.equal(f.state.settings[key('wy')], next)
  assert.deepEqual(f.state.installs,[])
})

test('network validation error does not undo successful local renewal; a stale intent cannot publish a replacement credential', async () => {
  const f=fixture()
  const old=wy('old'), next=wy('new')
  f.local('wy',old)
  f.state.remote={[key('wy')]:old}
  f.rotate('wy',old,next)
  f.state.failures.set(old,'unavailable')
  const result=await f.scoped('wy')
  assert.equal(result.failures.length,1)
  assert.equal(f.state.puts,0)
  assert.equal(f.state.settings[key('wy')],next)
  f.state.failures.delete(old)
  f.local('wy',wy('edited'))
  await f.run()
  assert.equal(f.state.settings[key('wy')],old)
  assert.equal(f.state.puts,0)
})

test('QQ preflight after a failed rotation still adopts a genuinely newer cloud token', async () => {
  const f=fixture()
  const old=qq('old'), next=qq('renewed'), concurrent=qq('cloud-new')
  f.local('tx',old)
  f.state.remote={[key('tx')]:concurrent,[srcKey]:'web'}
  f.rotate('tx',old,next)
  const result=await f.run('sync',{},preflight((_cookie,same,apply)=>{assert.equal(same,true);apply()}))
  assert.equal(result.outcomes.tx.proof.status,'valid')
  assert.equal(result.outcomes.tx.proof.status,'valid')
  assert.equal(f.state.settings[key('tx')],concurrent)
  assert.deepEqual(f.state.installs,['tx'])
})

test('manually pasted portable QQ credentials with an inferred web source retain renewal protection', async () => {
  const f=fixture()
  const old=qq('manual-old'), next=qq('manual-new')
  f.local('tx',old)
  f.state.settings[srcKey]=''
  f.state.remote={[key('tx')]:old,[srcKey]:'web'}
  f.rotate('tx',old,next)
  assert.equal(Object.values(f.state.settings['sync.webdav.cookieIntents'])[0].kind,'renewal')
  await f.scoped('tx')
  assert.equal(f.state.remote[key('tx')],next)
  assert.equal(f.state.puts,1)
  assert.deepEqual(f.state.installs,[])
})

test('another local renewal after an ambiguous upload can publish over the exact immediately preceding token', async () => {
  const f=fixture()
  const a=wy('first'), b=wy('second'), c=wy('third')
  f.local('wy',a)
  f.state.remote={[key('wy')]:a}
  f.rotate('wy',a,b)
  // The prior PUT landed but its acknowledgement and local completion record were lost.
  f.state.remote[key('wy')]=b
  f.rotate('wy',b,c)
  await f.scoped('wy')
  assert.equal(f.state.remote[key('wy')],c)
  assert.equal(f.state.puts,1)
  assert.deepEqual(f.state.installs,[])
})

test('preflight adopts same-account cloud Cookie, returns proof and observed predecessor; renewal writes once without revalidating cloud', async () => {
  const f = fixture()
  const a = wy('local'), b = wy('cloud'), c = wy('renewed')
  f.local('wy', a)
  f.state.remote = { [key('wy')]: b, [key('kg')]: kg('unchanged') }
  f.state.loggedOut = { tx: identity }
  const plan = (await f.preflight('wy')).outcomes.wy
  assert.equal(f.state.settings[key('wy')], b)
  assert.equal(plan.proof.cookie, b)
  assert.equal(plan.remoteHash, f.hash('wy', b))
  assert.equal(f.state.calls.length, 2)
  f.rotate('wy', b, c, plan.remoteHash)
  const result = await f.scoped('wy', { observedRemote: plan.remoteHash })
  assert.deepEqual(result.failures, [])
  assert.equal(f.state.puts, 1)
  assert.equal(f.state.remote[key('wy')], c)
  assert.equal(f.state.remote[key('kg')], kg('unchanged'))
  assert.deepEqual(f.state.loggedOut, { tx: identity })
  assert.deepEqual(f.state.calls.slice(2), [['wy', c]])
  await f.run()
  assert.equal(f.state.settings[key('wy')], c)
})

test('known predecessor fast write still compares a changed remote account and never uploads over it', async () => {
  const f = fixture()
  const a = wy('old'), c = wy('renewed')
  f.local('wy', a)
  f.state.remote = { [key('wy')]: a }
  const plan = (await f.preflight('wy')).outcomes.wy
  f.rotate('wy', a, c, plan.remoteHash)
  f.state.remote[key('wy')] = wy('other', '9999999')
  const result = await f.scoped('wy', { observedRemote: plan.remoteHash })
  assert.equal(result.rows.length, 1)
  assert.equal(f.state.puts, 0)
  assert.deepEqual(f.state.calls.map(x => x[0]), ['wy','wy'])
})

test('reusable current-round proof includes trusted NetEase identity and avoids another local verification', async () => {
  const f = fixture()
  const a = wy('local'), b = wy('remote'), c = wy('rotated')
  f.local('wy', a)
  f.state.remote = {[key('wy')]:b}
  const proof = cookie => ({status:'valid',cookie,profile:{verifiedAccountId:'3456789'}})
  const outcome = (await f.preflight('wy', {proof:proof(a)})).outcomes.wy
  assert.equal(outcome.proof.cookie,b)
  assert.deepEqual(f.state.calls,[['wy',b]])
  f.rotate('wy',b,c,outcome.remoteHash)
  await f.scoped('wy',{proof:proof(c),observedRemote:outcome.remoteHash})
  assert.equal(f.state.remote[key('wy')],c)
  assert.equal(f.state.puts,1)
  assert.deepEqual(f.state.calls,[['wy',b]])
})

test('startup conditional write conflict reports refreshed platform conflict to account initialization', async () => {
  const f=fixture()
  const a=wy('valid'), b=wy('invalid'), c=wy('other','9999999')
  f.local('wy',a)
  f.state.remote={[key('wy')]:b}
  f.state.failures.set(b,'invalid')
  f.state.beforePut=()=>{f.state.remote[key('wy')]=c;return true}
  const result=await f.run()
  assert.equal(result.outcomes.wy.conflict,true)
  assert.equal(result.rows.some(row=>row.id==='cookies:wy'),true)
  assert.equal(result.outcomes.wy.remoteHash,undefined)
  assert.equal(f.state.settings[key('wy')],a)
  assert.equal(f.state.remote[key('wy')],c)
})

test('accounts migration reads only data.cookies; webAccounts-only and malformed cookies never clear local credentials',async()=>{
  const f=fixture()
  f.state.missing=true;f.state.legacy={webAccounts:{cookies:{[key('wy')]:wy('legacy')}}}
  f.local('wy',wy('local'))
  const result=await f.run('download')
  assert.ok(result.failures.includes('云端未找到 Cookie 备份'))
  assert.equal(f.state.settings[key('wy')],wy('local'))
  assert.equal(f.state.puts,0)
  f.state.legacy={cookies:'invalid'}
  await assert.rejects(f.run(),/Cookie 备份格式无效/)
  assert.equal(f.state.puts,0)
  assert.equal(f.state.settings[key('wy')],wy('local'))
  assert.ok(f.state.paths.every(path=>path.endsWith('/cookies.json')||path.endsWith('/accounts.json')))
})

test('manual legacy Cookie download never writes or marks canonical file, canonical wins if both exist',async()=>{
  const f=fixture()
  f.state.missing=true;f.state.legacy={cookies:{[key('wy')]:wy('legacy')}}
  await f.run('download')
  assert.equal(f.state.settings[key('wy')],wy('legacy'))
  assert.equal(f.state.puts,0)
  await f.run()
  assert.equal(f.state.puts,1)
  const count=f.state.legacyReads
  await f.run()
  assert.equal(f.state.legacyReads,count)
  f.state.missing=true
  await assert.rejects(f.run(),/未找到/)
  assert.equal(f.state.legacyReads,count)
})

test('audio sources fetch only canonical source target, never settings or backup',async()=>{
  const f=fixture()
  f.state.sourceLocal={list:[],scripts:{}}
  await assert.rejects(f.runSources('download'),/未找到/)
  assert.deepEqual(f.state.paths.filter(path=>path.endsWith('.json')),['/fixture/user_apis.json'])
})

test('QQ renewal with missing authenticated IDs publishes exact predecessor through regular and scoped sync', async () => {
  for (const mode of ['normal', 'scoped', 'observed']) {
    const f=fixture()
    const old=qq('old'), next=qq('new')
    f.local('tx',old)
    f.state.remote = {[key('tx')]:old,[srcKey]:'web',[key('kg')]:kg('unchanged')}
    f.local('kg',kg('unchanged'))
    f.state.identities.set(old,{name:'same',userId:'1234567'})
    f.state.identities.set(next,{name:'same',userId:'1234567'})
    const observed = mode==='observed' ? f.hash('tx',old) : undefined
    f.rotate('tx',old,next,observed)
    const result=mode==='normal'?await f.run():await f.scoped('tx',{observedRemote:observed})
    assert.deepEqual(result.rows,[])
    assert.deepEqual(result.failures,[])
    assert.equal(f.state.remote[key('tx')],next)
    assert.equal(f.state.remote[key('kg')],kg('unchanged'))
    assert.equal(f.state.puts,1)
    assert.deepEqual(f.state.installs,[])
    assert.deepEqual(f.state.settings['sync.webdav.cookieIntents'],{})
    assert.ok(f.state.calls.some(([platform,raw])=>platform==='tx' && raw===old))
  }
})

test('QQ renewal with missing authenticated IDs preserves an intervening or merely observed cloud key', async () => {
  for (const observedRemote of [false,true]) {
    const f=fixture()
    const old=qq('old'), next=qq('new'), concurrent=qq('concurrent')
    f.local('tx',old)
    f.state.remote={[key('tx')]:concurrent,[srcKey]:'web'}
    for(const raw of [old,next,concurrent]) f.state.identities.set(raw,{name:'same',userId:'1234567'})
    const observed = observedRemote ? f.hash('tx',concurrent) : undefined
    f.rotate('tx',old,next,observed)
    const result=await f.scoped('tx',{observedRemote:observed})
    assert.equal(result.rows.length + result.failures.length,1)
    assert.equal(f.state.puts,0)
    assert.equal(f.state.settings[key('tx')],next)
    assert.equal(f.state.remote[key('tx')],concurrent)
    assert.equal(Object.values(f.state.settings['sync.webdav.cookieIntents'])[0].kind,'renewal')
  }
})
