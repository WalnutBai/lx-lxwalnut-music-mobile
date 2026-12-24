import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'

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
    remote: {}, loggedOut: {}, puts: 0, installs: [], calls: [], failures: new Map(),
    identities: new Map(), revision: 0, missing: false, legacy: undefined, afterInstall: undefined, failPersistence: false,
    settings: { [key('tx')]: '', [key('wy')]: '', [key('kg')]: '', [srcKey]: '',
      'sync.webdav.syncCookies': true, 'sync.webdav.url': 'fixture', 'sync.webdav.path': '/fixture/',
    },
  }
  const saved = new Map()
  const modules = new Map()
  let target, legacy
  const updateSetting = (values, origin) => { assert.equal(origin, 'webdav'); Object.assign(state.settings, values) }
  const mocks = {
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
    '@/plugins/storage': {
      getData: async id => saved.get(id),
      saveData: async (id, value) => { state.saves = (state.saves ?? 0) + 1; saved.set(id, structuredClone(value)) },
    },
    '@/utils/webdav': {
      readSharedFile: async path => path.endsWith('/user_apis.json') && state.sourceRemote ? { kind:'present', body:JSON.stringify({version:'2', data:state.sourceRemote}), etag:'sources' } : path === target.path && !state.missing
        ? { kind: 'present', body: JSON.stringify({ version: '3', data: { cookies: state.remote, loggedOut: state.loggedOut, extension: 1 } }), etag: 'v1' }
        : { kind: 'missing' },
      writeSharedFile: async (path, body, _current, isCurrent) => {
        if (path.endsWith('/user_apis.json')) {
          assert.ok(await isCurrent())
          state.sourceRemote = JSON.parse(body).data
          state.sourcePuts = (state.sourcePuts ?? 0) + 1
          return { kind:'written', current:{kind:'present',body} }
        }
        assert.equal(path, target.path)
        if (isCurrent) assert.equal(await isCurrent(), true)
        state.puts++
        const { data } = JSON.parse(body)
        if (!state.missing) assert.equal(data.extension, 1)
        state.remote = data.cookies
        state.loggedOut = data.loggedOut
        state.missing = false
        return { kind: 'written', current: { kind: 'present', body } }
      },
    },
    '@/core/platformAccount': {
      verifyWebDAVCookieCandidate: async (platform, cookie) => {
        state.calls.push([platform, cookie])
        const error = state.failures.get(cookie)
        if (error) return { status: error }
        const id = /(?:uin|userid|uid)=([0-9]+)/.exec(cookie)?.[1]
        return { status: 'valid', cookie, profile: state.identities.get(cookie) ?? { userId: id, verifiedAccountId: id } }
      },
      installValidatedWebDAVCookie: async (platform, cookie, current, _id, _commit, proof) => {
        assert.equal(proof.status, 'valid')
        assert.equal(proof.cookie, cookie)
        if (!current()) return 'stale'
        state.installs.push(platform)
        updateSetting({ [key(platform)]: cookie, ...(platform === 'tx' ? { [srcKey]: 'web' } : {}),
          ...load('core/sync/webdavCookieIntent.ts').cookieIntentPatch(platform) }, 'webdav')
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
      applySyncedUserApis: async data => { state.sourceLocal = data; state.sourceInstalls = (state.sourceInstalls ?? 0) + 1 },
    },
  }
  function load(id) {
    if (Object.hasOwn(mocks, id)) return mocks[id]
    const paths = {
      './webdavCookies': 'core/sync/webdavCookies.ts',
      './webdavSources': 'core/sync/webdavSources.ts',
      './webdavSharedState': 'core/sync/webdavSharedState.ts',
      './webdavCookieIntent': 'core/sync/webdavCookieIntent.ts',
      '@/utils/musicSdk/tx/qqCookie': 'utils/musicSdk/tx/qqCookie.ts',
      '@/utils/cookie': 'utils/cookie.ts',
    }
    id = paths[id] ?? id
    if (modules.has(id)) return modules.get(id)
    const src = readFileSync(new URL(id, base), 'utf8')
    const compilation = ts.transpileModule(src, { reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    })
    assert.deepEqual(compilation.diagnostics, [])
    const exports = {}
    modules.set(id, exports)
    new Function('require', 'exports', compilation.outputText)(load, exports)
    return exports
  }
  const { contentTarget } = load('core/sync/webdavSharedState.ts')
  target = contentTarget(state.settings, 'cookies.json')
  legacy = contentTarget(state.settings, 'accounts.json')
  const api = load('core/sync/webdavSharedItems.ts')
  return {
    state, saved, target,
    runSources: () => api.syncSharedSources({ target:contentTarget(state.settings,'user_apis.json'), legacy:contentTarget(state.settings,'settings.json'), mode:'sync', choices:{}, isCurrent:()=>true,getRevision:()=>state.revision }),
    setIntent: (platform, intent) => Object.assign(state.settings, load('core/sync/webdavCookieIntent.ts').cookieIntentPatch(platform, intent)),
    local: (platform, cookie) => { state.settings[key(platform)] = cookie; if (platform === 'tx') state.settings[srcKey] = 'web' },
    run: (mode = 'sync', choices = {}) => api.syncSharedCookies({
      target, legacy, mode, choices, isCurrent: () => true, getRevision: () => state.revision,
      readLegacyBackup: async () => state.legacy,
    }),
  }
}

test('C01 equal Cookie bytes make no profile lookup or upload; independent platforms share one conditional PUT', async () => {
  const f = fixture()
  f.local('tx', qq('old')); f.local('wy', wy('old'))
  f.state.remote = { [key('tx')]: qq('old'), [srcKey]: 'web', [key('wy')]: wy('old'), extension: 'opaque' }
  await f.run(); await f.run()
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

test('C05 unknown expiry uses common record; initial differing same-account values prompt', async () => {
  const f = fixture()
  f.local('tx', qq('local'))
  f.state.remote[key('tx')] = qq('remote')
  assert.equal((await f.run()).rows[0].id, 'cookies:tx')
  await f.run('resolve', { 'cookies:tx': 'remote' })
  assert.equal(f.state.settings[key('tx')], qq('remote'))
  f.local('tx', qq('local-new'))
  assert.deepEqual((await f.run()).rows, [])
  assert.equal(f.state.remote[key('tx')], qq('local-new'))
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
  f.state.afterInstall = () => { f.local('tx', qq('user')); f.state.revision++ }
  assert.match((await f.run()).failures[0], /账号已变化/)
  f.state.afterInstall = undefined
  assert.equal((await f.run()).rows[0].id, 'cookies:tx')
  assert.equal(f.state.settings[key('tx')], qq('user'))
})

test('matching Cookie bytes not recorded until local persistence succeeds', async () => {
  const f = fixture()
  f.local('tx', qq('same')); f.state.remote[key('tx')] = qq('same')
  f.state.failPersistence = true
  assert.match((await f.run()).failures[0], /读取、验证或保存失败/)
  f.state.failPersistence = false
  f.state.remote[key('tx')] = qq('different')
  assert.equal((await f.run()).rows[0].id, 'cookies:tx')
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
  // Historical mapping digest must be tolerated without rewriting unchanged state.
  f.saved.set(id, {...record,mapping:record.mapping.map(row=>({...row,digest:'old'}))})
  const saves = f.state.saves
  await f.runSources()
  assert.equal(f.state.saves,saves)
  assert.equal(f.state.scriptHashes??0,0)
  assert.equal(f.state.sourcePuts??0,0)
  assert.equal(f.state.sourceInstalls??0,0)
  f.state.sourceLocal.scripts.user_api_local = body + '2'
  await f.runSources()
  assert.equal(f.state.sourceRemote.scripts.cloud,body+'2')
  assert.equal(f.state.scriptHashes??0,0)
  assert.equal(f.state.sourcePuts,1)
  assert.equal(f.saved.get(id).mapping[0].digest,undefined)
})
