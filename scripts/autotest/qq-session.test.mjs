import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const {
  fingerprintQQMusicKey,
  mergeQQCookie,
  normalizeQQCookie,
  parseQQCookieCredential,
  QQAuthenticationError,
  QQ_RENEW_AGE,
  QQ_RETRY_BACKOFF,
  qqRenewalDue,
  qqMusicKeyExpiry,
} = require('../../.tmp/autotest/src/utils/musicSdk/tx/qqCookie.js')
const { createQQSession } = require('../../.tmp/autotest/src/utils/musicSdk/tx/qqSession.js')
const playlistRequestModule = require('../../.tmp/autotest/src/core/platformPlaylistRequests.js')
const manualCookieReplacement = require('../../.tmp/autotest/src/core/manualCookieReplacement.js')
const qqTrackIdentity = require('../../.tmp/autotest/src/utils/musicSdk/tx/qqTrackIdentity.js')

const NOW = 1700000000000
const expectedKeyId = (key) => createHash('sha256').update(key).digest('hex').slice(0, 12)

test('QQ diagnostic fingerprints contain no raw MusicKey and tolerate malformed input', () => {
  assert.equal(fingerprintQQMusicKey('fake-old'), expectedKeyId('fake-old'))
  assert.notEqual(fingerprintQQMusicKey('fake-old'), fingerprintQQMusicKey('fake-new'))
  assert.equal(fingerprintQQMusicKey(''), '-')
  assert.equal(fingerprintQQMusicKey('\ud800'), '-')
})
const payload = (id = '12345', key = 'fake-old', created = NOW - QQ_RENEW_AGE) =>
  `uin=${id}; qm_keyst=${key}; psrf_qqopenid=fake-open; psrf_qqaccess_token=fake-access; psrf_qqrefresh_token=fake-refresh; psrf_musickey_createtime=${created / 1000}`
const pause = () => {
  let resolve
  let reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const harness = ({ original = payload(), verify = async () => ({ name: 'test' }), renew, loginSource } = {}) => {
  let saved = original
  let source = loginSource
  let time = NOW
  const writes = []
  const statuses = []
  const calls = []
  const session = createQQSession({
    now: () => time,
    getCookie: () => saved,
    getLoginSource: () => source,
    writeCookie: (cookie) => {
      writes.push(cookie)
      saved = cookie
    },
    setStatus: (snapshot, status) => statuses.push([snapshot.cookie, status]),
    verify,
    renew: (cookie, kind) => {
      calls.push([cookie, kind])
      return (
        renew?.(cookie, kind) ??
        Promise.resolve({ result: 'ok', cookie: mergeQQCookie(cookie, { qm_keyst: 'fake-new' }) })
      )
    },
  })
  return {
    ...session,
    writes,
    statuses,
    calls,
    advance: (ms) => {
      time += ms
    },
    replace: (cookie) => {
      saved = cookie
      session.observe()
    },
    get: () => saved,
    setLoginSource: (value) => { source = value; session.observe() },
  }
}

test('QQ track parser keeps numeric ID and MID separate across old and new shapes', () => {
  const { resolveQQTrack, getQQLikedSongKey } = qqTrackIdentity
  assert.deepEqual(resolveQQTrack({ source: 'tx', songId: '00042', songmid: 'track42', songtype: '1' }),
    { songId: '42', songMid: 'track42' })
  assert.deepEqual(resolveQQTrack({ source: 'tx', id: 'tx_ABC', meta: { id: '00042', songId: 'ABC', songType: 111 } }),
    { songId: '42', songMid: 'ABC' })
  assert.equal(getQQLikedSongKey({ source: 'tx', id: 'tx_ABC', meta: { id: Number.MAX_SAFE_INTEGER + 1, songId: 'ABC' } }), '')
  assert.equal(getQQLikedSongKey({ source: 'tx', songId: '90071992547409931234' }), '90071992547409931234')
})

test('MID-only QQ records become observable under the numeric likes key after exact resolution', () => {
  const { getQQLikedSongKey, rememberQQTrackId } = qqTrackIdentity
  const track = { source: 'tx', id: 'tx_LegacyMid42', meta: { songId: 'LegacyMid42' } }
  assert.equal(getQQLikedSongKey(track), '')
  rememberQQTrackId('LegacyMid42', '0042')
  const liked = new Set(['42'])
  assert.equal(getQQLikedSongKey(track), '42')
  assert.ok(liked.has(getQQLikedSongKey(track)))
  liked.clear()
  assert.equal(liked.has(getQQLikedSongKey(track)), false)
})

test('live QQ-like hook reacts when a MID-only song gets its numeric identity after a write', () => {
  const track = { source: 'tx', id: 'tx_OldHookMid', meta: { songId: 'OldHookMid' } }
  const state = { tx_liked_song_ids: new Set() }
  let rendered
  let callback
  const heart = load('src/core/qqHeart.ts', {
    '@/core/platformPlaylists': {},
    '@/core/platformPlaylistSession': { capturePlaylistAccount: () => ({ version: 1 }) },
    '@/core/playlistTrackChanges': {},
    '@/store/user/state': { __esModule: true, default: state },
    '@/utils/musicSdk/tx/user': {},
    '@/utils/musicSdk/tx/qqTrackIdentity': qqTrackIdentity,
    '@/utils/tools': {},
  })
  const { useIsTxLiked } = load('src/store/user/hook.ts', {
    '@/core/qqHeart': heart,
    react: {
      useEffect(fn) { fn() },
      useState(init) { rendered = init(); return [rendered, (next) => { rendered = next(rendered) }] },
    },
    './state': state,
    '@/utils/musicSdk/tx/qqTrackIdentity': qqTrackIdentity,
    '@/core/platformPlaylistSession': {},
    '@/core/platformPlaylists': {},
    '@/store/setting/hook': {},
    '@/utils/log': {},
  }, { global: { state_event: { on(_event, fn) { callback = fn }, off() {} } } })
  assert.equal(useIsTxLiked(track), false)
  qqTrackIdentity.rememberQQTrackId('OldHookMid', '421')
  state.tx_liked_song_ids.add('421')
  callback()
  assert.equal(rendered, true)
  state.tx_liked_song_ids.clear()
  callback()
  assert.equal(rendered, false)
})

test('QQ Cookie parser preserves large IDs, duplicate values, case, and separators', () => {
  const cookie =
    'Cookie: UIN=o00090071992547409931234; qqmusic_key=old; QQMusic_Key=x==&t=1; qqmusic_key=undefined; x=left=right&value=ok'
  const parsed = parseQQCookieCredential(cookie)
  assert.equal(parsed.musicid, '90071992547409931234')
  assert.equal(parsed.musickey, 'x==&t=1')
  assert.equal(parsed.get('x'), 'left=right&value=ok')
  assert.match(normalizeQQCookie(cookie), /QQMusic_Key=x==&t=1/)
  assert.equal(parseQQCookieCredential('uin=3; qm_keyst='), null)
  const merged = mergeQQCookie(cookie, { qqmusic_key: 'next', x: '', absent: '' })
  assert.equal(parseQQCookieCredential(merged).get('x'), 'left=right&value=ok')
  assert.equal(
    parseQQCookieCredential(mergeQQCookie(cookie, { qqmusic_key: 'x; uin=1' })).musicid,
    parsed.musicid
  )
})

test('startup never skips incomplete QQ web credentials just because refresh tokens exist', async () => {
  const incomplete = payload('12345', '', NOW)
  const q = harness({ original: incomplete, verify: () => assert.fail('must report incomplete before validation') })
  assert.deepEqual(await q.run('startup'), { success: false, skipped: true, reason: 'incomplete' })
  assert.equal(q.statuses.at(-1)[1], 'incomplete')
  assert.equal(q.calls.length, 0)
  const skey = harness({ original: incomplete + '; p_skey=fixture' })
  await skey.run('startup')
  assert.equal(skey.statuses.at(-1)[1], 'valid')
  assert.equal(skey.calls.length, 0)
})

test('WeChat key keeps WeChat identity even beside complete stale QQ tokens', async () => {
  const cookie = payload() + '; wxuin=18446744073709551616; tmelogintype=1; qqmusic_key=W_X_fake'
  const parsed = parseQQCookieCredential(cookie)
  assert.equal(parsed.musicid, '18446744073709551616')
  assert.equal(parsed.kind, 'wechat')
  assert.equal(parsed.webRefresh, false)
  const q = harness({ original: cookie })
  await q.run('startup')
  assert.equal(q.calls.length, 0)
  assert.equal(q.statuses.at(-1)[1], 'valid')
})

test('QQ web grant uses CGI type 2 without changing the historical signed type', () => {
  const cookie = payload() + '; login_type=1'
  const credential = parseQQCookieCredential(cookie)
  assert.equal(credential.kind, 'qq')
  assert.equal(credential.loginSource, 'web')
  assert.equal(credential.loginType, 2)
  assert.equal(credential.legacyLoginType, 1)
  assert.equal(credential.webRefresh, true)
  const bare = parseQQCookieCredential('uin=12345; qm_keyst=fake-key; tmeLoginType=1')
  assert.equal(bare.kind, 'qq')
  assert.equal(bare.loginSource, 'unknown')
  assert.equal(bare.webRefresh, false)
  const wx = parseQQCookieCredential('uin=1; wxuin=2; qm_keyst=fake-key; login_type=wechat')
  assert.equal(wx.kind, 'wechat')
  assert.equal(wx.musicid, '2')
  assert.equal(wx.webRefresh, false)
})

test('conflicting QQ account IDs disable renewal and business writes', async () => {
  const cookie = payload() + '; qqmusic_uin=654321; login_type=1'
  const credential = parseQQCookieCredential(cookie)
  assert.equal(credential.identityConflict, true)
  assert.equal(credential.webRefresh, false)
  const q = harness({ original: cookie })
  await q.run('manual')
  assert.equal(q.calls.length, 0)
  const api = businessAccess(q)
  await assert.rejects(
    api.withQQBusinessAuth(q.observe(), false, async () => assert.fail('must not write'), () => false),
    /账号标识冲突/
  )
})

test('QQ renewal verifies the changed key specifically; old skey cannot accept a bad key', async () => {
  const original = payload('12345') + '; p_skey=old-skey'
  const candidate = payload('12345', 'new-fake') + '; p_skey=old-skey'
  const modes = []
  const q = harness({
    original,
    async verify(cookie, mode) {
      modes.push(mode)
      if (cookie.includes('new-fake') && mode === 'renewed-key') throw new QQAuthenticationError()
      return { name: 'Legacy profile' }
    },
    renew: async () => ({ result: 'ok', cookie: candidate }),
  })
  const result = await q.run('manual')
  assert.equal(result.rotated, undefined)
  assert.deepEqual(modes, ['renewed-key', 'profile'])
  assert.equal(q.writes.length, 0)
  assert.equal(q.get(), original)
})

test('QQ preserves a structurally valid newly returned key on a temporary validation timeout', async () => {
  const original = payload('12345')
  const candidate = payload('12345', 'new-fake')
  const q = harness({
    original,
    async verify(_cookie, mode) {
      if (mode === 'renewed-key') throw new Error('timeout')
      return { name: 'Legacy profile' }
    },
    renew: async () => ({ result: 'ok', cookie: candidate }),
  })
  assert.equal((await q.run('manual')).rotated, true)
  assert.match(q.get(), /new-fake/)
  assert.equal(q.statuses.at(-1)[1], 'error')
})

test('web startup renews at 48h without expiry or 24h before the known deadline', async () => {
  const fresh = payload('12345', 'fake-old', NOW)
  const q = harness({ original: fresh })
  await q.run('startup')
  await q.run('foreground')
  await q.run('hourly')
  assert.equal(q.calls.length, 0)
  const hour = 3600000
  const day = 24 * hour
  const withExpiry = fresh + '; psrf_musickey_expiresAt=' + (NOW + 3 * day) / 1000
  assert.equal(qqRenewalDue(fresh + '; psrf_access_token_expiresAt=1', NOW + day), false)
  assert.equal(qqRenewalDue(fresh, NOW + 2 * day - 1), false)
  assert.equal(qqRenewalDue(fresh, NOW + 2 * day), true)
  assert.equal(qqRenewalDue(withExpiry, NOW + 2 * day - 1), false)
  assert.equal(qqRenewalDue(withExpiry, NOW + 2 * day), true)
  assert.equal(qqRenewalDue(fresh + '; keyExpiresIn=259200', NOW + 2 * day), true)
  const native = `uin=12345; qm_keyst=fake-old; refresh_key=fake-refresh; psrf_musickey_createtime=${NOW / 1000}`
  assert.equal(qqRenewalDue(native, NOW + day - 1), false)
  assert.equal(qqRenewalDue(native, NOW + day), true)
  const startup = harness({ original: withExpiry })
  startup.advance(2 * day)
  assert.equal((await startup.run('startup')).rotated, true)
  assert.equal(startup.calls.length, 1)
  assert.equal(qqRenewalDue(fresh + '; key_expires_in=7200', NOW + 5760000), true)
  assert.equal(qqRenewalDue(fresh + '; keyExpiresIn=7200', NOW + 5759999), false)
  assert.equal(qqRenewalDue(fresh + '; psrf_musickey_expiresAt=1700007200', NOW + 3599999), false)
  q.advance(QQ_RENEW_AGE)
  const result = await q.run('hourly')
  assert.equal(result.rotated, true)
  assert.equal(q.calls.length, 1)
  assert.match(q.get(), /qm_keyst=fake-new/)
})

test('startup, foreground and rejection join one renewal and keep account lineage', async () => {
  const renew = pause()
  const q = harness({ renew: () => renew.promise })
  const original = q.observe()
  const a = q.run('startup')
  const b = q.run('foreground')
  const c = q.run('authFailure')
  assert.equal(a, b)
  assert.equal(a, c)
  renew.resolve({ result: 'ok', cookie: payload('12345', 'fake-new', NOW) })
  await Promise.all([a, b, c])
  assert.equal(q.calls.length, 1)
  assert.equal(q.writes.length, 1)
  assert.notEqual(q.observe().version, original.version)
  assert.equal(q.observe().accountVersion, original.accountVersion)
})

for (const [name, replacements] of [
  ['logout', ['']],
  ['A→B', [payload('23456', 'second')]],
  ['A→B→A', [payload('23456', 'second'), payload()]],
]) {
  for (const outcome of ['success', 'failure']) {
    test(`${name}: stale ${outcome} cannot write or change login status`, async () => {
      const renew = pause()
      const q = harness({ renew: () => renew.promise })
      const attempt = q.run('startup')
      for (let i = 0; !q.calls.length && i < 20; i++) await new Promise(setImmediate)
      assert.equal(q.calls.length, 1)
      for (const cookie of replacements) q.replace(cookie)
      if (outcome === 'success')
        renew.resolve({ result: 'ok', cookie: payload('12345', 'fake-new') })
      else renew.reject(new Error('fake network secret not for logs'))
      assert.equal((await attempt).reason, 'stale')
      assert.equal(q.writes.length, 0)
      assert.deepEqual(
        q.statuses.map(([, status]) => status),
        []
      )
      assert.equal(q.get(), replacements.at(-1))
    })
  }
}

test('temporary errors preserve cookie and pending retry returns after 30 minutes', async () => {
  const original = payload()
  const q = harness({
    original,
    verify: async () => {
      throw new QQAuthenticationError()
    },
    renew: async () => ({ result: 'unknown' }),
  })
  await q.run('authFailure')
  await q.run('foreground')
  q.advance(QQ_RETRY_BACKOFF - 1)
  await q.run('authFailure')
  assert.equal(q.calls.length, 1)
  assert.equal(q.get(), original)
  assert.equal(q.statuses.at(-1)[1], 'error')
  q.advance(1)
  await q.run('foreground')
  assert.equal(q.calls.length, 2)
})

test('web automatic renewal rechecks the old music key only after a business rejection', async () => {
  for (const [result, verification, expected] of [
    ['unknown', 'valid', []],
    ['rejected', 'valid', ['valid']],
    ['rejected', 'expired', ['expired']],
    ['rejected', 'error', []],
  ]) {
    const calls = []
    const q = harness({
      verify: async (cookie, mode) => {
        calls.push([cookie, mode])
        if (verification === 'expired') throw new QQAuthenticationError()
        if (verification === 'error') throw new Error('temporary network error')
        return { name: 'test' }
      },
      renew: async () => ({ result }),
    })
    const original = q.get()
    await q.run('startup')
    assert.equal(q.calls.length, 1)
    assert.deepEqual(calls, result === 'rejected' ? [[original, 'renewed-key']] : [])
    assert.deepEqual(q.statuses.map(([, status]) => status), expected)
    assert.equal(q.writes.length, 0)
  }
})

test('only an authenticated rejection and an unusable renewal can mark QQ expired', async () => {
  const q = harness({
    verify: async () => {
      throw new QQAuthenticationError()
    },
    renew: async () => ({ result: 'rejected' }),
  })
  await q.run('authFailure')
  assert.equal(q.statuses.at(-1)[1], 'expired')
  await q.run('authFailure')
  assert.equal(q.statuses.at(-1)[1], 'expired')
  assert.equal(q.calls.length, 1)
  assert.equal(q.writes.length, 0)
})

const txCookieModule = require('../../.tmp/autotest/src/utils/musicSdk/tx/qqCookie.js')

const load = (path, mocks, globals = {}, extra = '') => {
  const file = new URL('../../' + path, import.meta.url)
  const module = ts.transpileModule(readFileSync(file, 'utf8') + extra, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    reportDiagnostics: true,
  })
  assert.deepEqual(module.diagnostics, [])
  const exports = {}
  if (path === 'src/utils/musicSdk/tx/user.ts' && !Object.hasOwn(mocks, '@/store/user/state'))
    mocks = { '@/store/user/state': load('src/store/user/state.ts', {}), ...mocks }
  if ((path === 'src/utils/musicSdk/tx/user.ts' || path === 'src/utils/musicSdk/tx/songList.js') && !Object.hasOwn(mocks, './qqDiss'))
    mocks = { './qqDiss': load('src/utils/musicSdk/tx/qqDiss.ts', {}), ...mocks }
  runInNewContext(
    module.outputText,
    {
      exports,
      require(id) {
        assert.ok(Object.hasOwn(mocks, id), 'Missing mock ' + id)
        return mocks[id]
      },
      ...globals,
    },
    { filename: path }
  )
  return exports
}

const accountViewFixture = ({
  verify,
  verifyWy,
  cached,
  renewal,
  original = payload('12345', 'fake-old', Date.now()),
  originalWy = '',
}) => {
  const candidate = mergeQQCookie(original, { qm_keyst: 'fake-new' })
  const setting = { 'common.tx_cookie': original, 'common.tx_cookie_source': 'web', 'common.wy_cookie': originalWy }
  const effects = []
  const checks = []
  const logs = []
  const configListeners = new Set()
  const updateSetting = (diff) => {
    Object.assign(setting, diff)
    for (const listener of configListeners) listener(Object.keys(diff))
  }
  const api = load('src/core/platformAccount.ts', {
    './manualCookieReplacement': manualCookieReplacement,
    './sync/webdavCookieIntent': { cookieIntentPatch: () => ({}), currentCookieIntent: () => undefined, renewalCookieIntentPatch: () => ({}) },
    '@/utils/wyCookieNativeSync': { enqueueWyCookieNativeSync() {} },
    '@/core/platformPlaylistSession': {},
    '@react-native-async-storage/async-storage': {
      getItem: async () => cached ? JSON.stringify({ tx: { cookieHash: original, status: 'valid', profile: cached } }) : null,
      setItem: async () => {},
    },
    react: { useState: () => [0, () => {}], useEffect: (effect) => effects.push(effect) },
    'react-native': {},
    '@/store/setting/state': { setting },
    '@/utils/cookie': load('src/utils/cookie.ts', {}),
    '@/utils/musicSdk/wy/user': { getUserInfo: verifyWy },
    '@/utils/musicSdk/tx/login': { requestQQCredentialRenewal: renewal ?? (async () => ({ result: 'ok', cookie: candidate })) },
    '@/utils/musicSdk/tx/qqCookie': txCookieModule,
    '@/utils/musicSdk/tx/qqSession': { createQQSession },
    '@/utils/musicSdk/tx/qqSessionAccess': {},
    '@/store/setting/action': { flushSetting() {} },
    '@/utils/musicSdk/tx/user': {
      getUserInfo: async (cookie, mode) => {
        checks.push([cookie, mode])
        return verify(cookie, mode)
      },
    },
    '@/utils/musicSdk/kg/user': {},
    '@/utils/tools': { toMD5: (value) => value },
    '@/core/common': { updateSetting },
    '@/utils/log': { txLog: { info: (...args) => logs.push(args.join(' ')) }, LOG_SOURCE: { ACCOUNT: 'ACCOUNT' }, createLog: () => ({ info: (...args) => logs.push(args.join(' ')), warn: (...args) => logs.push(args.join(' ')) }) },
  }, {
    global: {
      app_event: { webdavSyncChanged() {}, emit() {}, on() {} },
      state_event: {
        on: (_event, listener) => configListeners.add(listener),
        off: (_event, listener) => configListeners.delete(listener),
      },
    },
  })
  return {
    api, candidate, checks, logs, original,
    show(cookie = setting['common.tx_cookie'], visible = true) {
      effects.length = 0
      const view = api.usePlatformAccount('tx', cookie, visible)
      for (const effect of effects) effect()
      return view
    },
    switchTo(cookie) { updateSetting({ 'common.tx_cookie': cookie }) },
    saved() { return setting['common.tx_cookie'] },
    savedWy() { return setting['common.wy_cookie'] },
  }
}

test('manual QQ verifies once and installs only the newly verified account', async () => {
  const reply = pause()
  const q = accountViewFixture({ verify: (_cookie, mode) => {
    assert.equal(mode, 'manual')
    return reply.promise
  } })
  const candidate = payload('98765', 'fake-manual')
  const request = q.api.replaceManualPlatformCookie('tx', candidate)
  assert.equal(q.api.replaceManualPlatformCookie('tx', candidate), undefined)
  assert.equal(q.saved(), q.original)
  reply.resolve({ name: 'New account', avatar: '', uin: '98765' })
  assert.equal(await request, 'saved')
  assert.equal(q.saved(), candidate)
  assert.equal(q.show(candidate, false).profile.userId, '98765')
  assert.equal(q.checks.length, 1)
})

test('manual NetEase leaves old Cookie untouched until verification, then schedules native sync before completion', async () => {
  const reply = pause()
  const newCookie = 'MUSIC_U=fake-new'
  const previous = 'MUSIC_U=fake-old'
  const q = accountViewFixture({ originalWy: previous, verifyWy: async (cookie, isolated) => {
    assert.equal(cookie, newCookie)
    assert.equal(isolated, true)
    return reply.promise
  } })
  const nativeSync = []
  const result = q.api.replaceManualPlatformCookie('wy', newCookie, (cookie) => {
    assert.equal(q.savedWy(), newCookie)
    nativeSync.push(cookie)
  })
  assert.equal(q.savedWy(), previous)
  assert.equal(nativeSync.length, 0)
  reply.resolve({ name: 'Verified NetEase', userId: '2' })
  assert.equal(await result, 'saved')
  assert.deepEqual(nativeSync, [newCookie])
  assert.equal(q.savedWy(), newCookie)
})

for (const oldValid of [true, false]) {
  test(`manual NetEase verifies and saves the newest pasted pair when the older pair is ${oldValid ? 'valid' : 'invalid'}`, async () => {
    const previous = 'MUSIC_U=current; __csrf=current'
    const older = 'MUSIC_U=older; __csrf=older; os=android'
    const newest = 'MUSIC_U=newest; __csrf=newest; os=android'
    const pasted = older + '; MUSIC_U=newest; __csrf=newest'
    const checks = []
    const installed = []
    const q = accountViewFixture({ originalWy: previous, verifyWy: async (cookie, isolated) => {
      checks.push([cookie, isolated])
      if (cookie !== newest && !(oldValid && cookie === older)) throw new Error('Cookie 无效')
      return { name: 'Verified NetEase', userId: '2' }
    } })

    assert.equal(await q.api.replaceManualPlatformCookie('wy', pasted, (cookie) => installed.push(cookie)), 'saved')
    assert.deepEqual(checks, [[newest, true]])
    assert.equal(q.savedWy(), newest)
    assert.deepEqual(installed, [newest])
  })
}

test('invalid or unavailable manual QQ results do not replace existing login', async () => {
  for (const [failure, result] of [[new QQAuthenticationError(), 'invalid'], [new Error('offline'), 'unavailable']]) {
    const q = accountViewFixture({ verify: async () => { throw failure } })
    assert.equal(await q.api.replaceManualPlatformCookie('tx', payload('98765', 'fake-new')), result)
    assert.equal(q.saved(), q.original)
  }
})

test('manual verification cannot restore credentials after logout and switch-back', async () => {
  const lookup = pause()
  const q = accountViewFixture({ verify: () => lookup.promise })
  const request = q.api.replaceManualPlatformCookie('tx', payload('98765', 'fake-new'))
  q.switchTo('')
  q.switchTo(q.original)
  lookup.resolve({ name: 'Stale result', avatar: '', uin: '98765' })
  assert.equal(await request, 'stale')
  assert.equal(q.saved(), q.original)
})

test('logout with no prior Cookie cancels pending manual first login without any setting change', async () => {
  const lookup = pause()
  const q = accountViewFixture({ original: '', verify: () => lookup.promise })
  const request = q.api.replaceManualPlatformCookie('tx', payload('98765', 'fake-new'))
  q.api.cancelManualCookieReplacement('tx')
  lookup.resolve({ name: 'Stale result', avatar: '', uin: '98765' })
  assert.equal(await request, 'stale')
  assert.equal(q.saved(), '')
  const myPage = readFileSync(new URL('../../src/screens/Home/Vertical/MyPage.tsx', import.meta.url), 'utf8')
  const qqWebLogin = readFileSync(new URL('../../src/components/QQWebLoginModal.tsx', import.meta.url), 'utf8')
  assert.match(myPage, /const openCookieEditor = \(\) => \{[\s\S]*?cancelManualCookieReplacement\(id\)/)
  assert.match(myPage, /saveManualPlatformCookie\(\s*id,\s*cookieDraft,\s*id === 'wy' \? enqueueWyCookieNativeSync : undefined/)
  assert.doesNotMatch(myPage, /updateSetting\(\{ 'common\.(?:wy|tx)_cookie': text \}/)
  assert.match(myPage, /setPlatformSheetOpen\(true\)[\s\S]*onHide=\{\(\) => setPlatformSheetOpen\(false\)\}/)
  assert.match(qqWebLogin, /const handleLogout = async \(\) => \{\s*cancelManualCookieReplacement\('tx'\)/)
})

test('isolated QQ verification forwards the candidate and unmodified signed body to the native boundary', async () => {
  const wire = []
  const { fetchIsolatedProfile } = load('src/utils/request.js', {
    'react-native-background-timer': {},
    './message': {},
    './musicSdk/options': {},
    pako: {},
    'react-native': { NativeModules: { UtilsModule: {
      verifyManualCookieRequest: async (...args) => {
        wire.push(args)
        return { statusCode: 200, text: '{"code":1000}' }
      },
    } } },
    '@/store/setting/state': { setting: { 'common.tx_cookie': 'uin=555; qm_keyst=fake-active' } },
    '@/utils/cookie': {},
    './musicSdk/tx/qqCookie': txCookieModule,
    '@/utils/log': {},
  })
  const { postQQAuth } = load('src/utils/musicSdk/tx/qqAuthRequest.ts', {
    '../../request': { fetchIsolatedProfile },
    'rn-fetch-blob': { config: () => assert.fail('shared transport must not run') },
  })
  const candidate = 'uin=90071992547409931234; qm_keyst=fake-candidate'
  const body = '{"comm":{"uin":90071992547409931234}}'
  const response = await postQQAuth(candidate, body, '?sign=fake', true)
  assert.equal(response.body.code, 1000)
  assert.equal(wire.length, 1)
  assert.equal(wire[0][0], 'https://u.y.qq.com/cgi-bin/musicu.fcg?sign=fake')
  assert.equal(wire[0][2].Cookie, candidate)
  assert.equal(wire[0][3], body)
})

test('NetEase isolated profile checks the pasted Cookie without triggering renewal', async () => {
  const requests = []
  let response = { statusCode: 200, body: { code: 200, account: { id: 321 } } }
  const { default: user } = load('src/utils/musicSdk/wy/user.js', {
    '@/core/platformPlaylistSession': {},
    '@/utils/cookie': {},
    '../../request': {
      httpFetch: () => assert.fail('shared transport must not run'),
      fetchIsolatedProfile: async (...args) => { requests.push(args); return response },
    },
    './utils/crypto': { weapi: (value) => value },
    './utils': {},
    '@/utils/data': {},
    '@/utils/tools': {},
    '@/utils/log': {},
    '@/utils/wyRenewal': {},
    '@/store/setting/state': {},
    '@/store/user/action': {},
    '@/utils/accountInfo': { extractAccountInfo: () => ({ name: 'Verified profile' }) },
  })
  user.refreshLoginToken = () => assert.fail('manual Cookie does not launch routine renewal')
  const candidate = 'MUSIC_U=fake-new; __csrf=fake-csrf'
  assert.equal((await user.getUserInfo(candidate, true)).userId, '321')
  assert.equal(requests[0][1].headers.cookie, candidate)
  assert.equal(requests[0][1].form.csrf_token, 'fake-csrf')
  response = { statusCode: 200, body: { code: 200, account: null } }
  await assert.rejects(user.getUserInfo(candidate, true), /过期|无效/)
  response = { statusCode: 503 }
  await assert.rejects(user.getUserInfo(candidate, true), /HTTP 503/)
})

test('the QQ account check log correlates the before and verified after keys without secrets', async () => {
  const q = accountViewFixture({ verify: async () => ({ name: 'Test Name', avatar: 'fake-avatar', uin: '12345' }) })
  await q.api.renewCurrentQQAccount()
  assert.equal(q.logs.length, 1)
  const row = q.logs[0]
  assert.match(row, /qq_check_result trigger=manual status=valid result=renewed/)
  assert.ok(row.includes('old_key=' + expectedKeyId('fake-old')))
  assert.ok(row.includes('active_key=' + expectedKeyId('fake-new')))
  assert.doesNotMatch(row, /fake-(old|new|refresh)|12345/)
})

test('same-account renewal retains the cached QQ profile on transient failure, but switching never shows the old profile', async () => {
  const cached = { name: 'Test Name', avatar: 'fake-avatar' }
  const q = accountViewFixture({ cached, verify: async () => { throw new Error('fake timeout') } })
  assert.equal((await q.api.renewCurrentQQAccount()).rotated, true)
  const view = q.show()
  assert.equal(view.status, 'valid')
  assert.equal(view.profile.name, cached.name)
  assert.equal(view.profile.avatar, cached.avatar)
  await new Promise(setImmediate)
  assert.deepEqual(q.checks, [[q.candidate, 'renewed-key']])
  q.switchTo(payload('54321', 'other-account', Date.now()))
  assert.equal(q.show(undefined, false).profile, null)
})

test('a cached QQ profile does not turn an explicitly rejected session back to valid', async () => {
  const q = accountViewFixture({
    cached: { name: 'Old', avatar: 'old-avatar' },
    verify: async () => { throw new QQAuthenticationError() },
    renewal: async () => ({ result: 'unknown' }),
  })
  await q.api.checkPlatformAccount('tx')
  assert.equal(q.show(undefined, false).status, 'error')
})

test('reading a visible missing QQ profile tries once and can retry on the next use', async () => {
  let unavailable = true
  const q = accountViewFixture({
    verify: async () => {
      if (unavailable) throw new Error('fake timeout')
      return { name: 'Recovered', avatar: 'fake-avatar' }
    },
  })
  q.show(undefined, false)
  await new Promise(setImmediate)
  assert.equal(q.checks.length, 0)
  q.show()
  await new Promise(setImmediate)
  assert.equal(q.checks.length, 1)
  unavailable = false
  q.show()
  await new Promise(setImmediate)
  assert.equal(q.checks.length, 2)
  assert.equal(q.show().profile.name, 'Recovered')
  await new Promise(setImmediate)
  assert.equal(q.checks.length, 2)
})

const detailResult = (ids, page = 1, total = ids.length, limit = 30) => ({
  list: ids.map(id => ({ id })), total, page, limit,
})
const detailFixture = (read, detailState = {}) => {
  let version = 1
  const {
    getListDetail, getListDetailAll, clearListDetailCache, markPlaylistDetailStale,
    needsPlaylistPageRebuild, getFreshPlaylistPrefix, capturePlaylistDetailRead, getPlaylistDetailGeneration,
  } = load(
    'src/core/songlist.ts',
    {
      './platformPlaylistSession': {
        capturePlaylistAccount: source => ({ source, version }),
        isCurrentPlaylistAccount: account => account.version === version,
      },
      '@/store/songlist/state': detailState,
      '@/store/songlist/action': {},
      '@/store/user/state': { kg_subscribed_playlists: [{ id: 'global-kg-id', listid: 12, isFavorites: true }] },
      '@/utils': { deduplicationList: list => list, toNewMusicInfo: value => value },
      '@/utils/musicSdk': Object.fromEntries(['wy', 'tx', 'kg'].map(source => [
        source, { songList: { getListDetail: (id, page) => read(source, id, page) } },
      ])),
      '@/utils/debugLog': { logListHead() {} },
    },
    { global: {} }
  )
  return { getListDetail, getListDetailAll, clearListDetailCache, markPlaylistDetailStale, needsPlaylistPageRebuild, getFreshPlaylistPrefix, capturePlaylistDetailRead, getPlaylistDetailGeneration, switchAccount: () => { version++ } }
}

test('forced playlist detail refresh requests the current page even when cached', async () => {
  let calls = 0
  const f = detailFixture(async () => detailResult([++calls]))
  assert.equal((await f.getListDetail('12', 'tx', 1)).list[0].id, 1)
  assert.equal((await f.getListDetail('12', 'tx', 1, true)).list[0].id, 2)
  assert.equal(calls, 2)
  assert.equal((await f.getListDetailAll('tx', '12', true))[0].id, 3)
})

test('a fresh confirmed empty playlist is accepted by every cached platform detail', async () => {
  for (const source of ['wy', 'tx', 'kg']) {
    let count = 1
    const f = detailFixture(async () => detailResult(count ? ['old'] : [], 1, count))
    assert.equal((await f.getListDetail('12', source, 1)).list.length, 1)
    count = 0
    const result = await f.getListDetail('12', source, 1, true)
    assert.equal(result.list.length, 0)
    assert.equal(result.total, 0)
  }
})

test('publishing a write invalidates detail without pulling it globally', async () => {
  let reads = 0
  const f = detailFixture(async () => detailResult([++reads]))
  const patch = trackChangesFixture(() => {}, f.markPlaylistDetailStale)
  assert.equal((await f.getListDetail('12', 'tx', 1)).list[0].id, 1)
  patch.publishPlaylistTrackChanges({ source: 'tx', listId: '12', added: [playlistSong('2')] })
  await tick()
  assert.equal(reads, 1)
  assert.equal((await f.getListDetail('12', 'tx', 1, true)).list[0].id, 2)
})

test('a stale paged playlist rebuilds its prefix only on pagination demand and does not lose the offset track', async () => {
  let tracks = Array.from({ length: 140 }, (_, i) => String(i + 1))
  const requests = []
  const f = detailFixture(async (_source, _id, page) => {
    requests.push(page)
    return detailResult(tracks.slice((page - 1) * 100, page * 100), page, tracks.length, 100)
  })
  for (let page = 1; page <= 3; page++) await f.getListDetail('12', 'wy', page)
  assert.deepEqual(requests, [1])
  const oldDisplayed = f.getPlaylistDetailGeneration('wy', '12')
  tracks = tracks.slice(1)
  f.markPlaylistDetailStale('wy', '12')
  assert.equal(f.needsPlaylistPageRebuild('wy', '12', 3), true)
  await assert.rejects(f.getListDetail('12', 'wy', 3), /发生修改/)
  assert.equal(f.needsPlaylistPageRebuild('wy', '12', 4), true)
  assert.deepEqual(requests, [1])
  const prefix = await f.getFreshPlaylistPrefix('wy', '12', 4)
  assert.deepEqual(requests, [1, 1, 2])
  assert.equal(prefix.list.map((track) => track.id).join(','), tracks.slice(0, 120).join(','))
  assert.equal(prefix.total, 139)
  assert.equal(f.needsPlaylistPageRebuild('wy', '12', 4, oldDisplayed), true)
  assert.equal(f.needsPlaylistPageRebuild('wy', '12', 4, f.getPlaylistDetailGeneration('wy', '12')), false)
  const result = await f.getFreshPlaylistPrefix('wy', '12', 4)
  assert.equal(result.list.length, 120)
  assert.deepEqual(requests, [1, 1, 2])
})

test('an in-flight imported playlist refresh cannot overwrite a confirmed local edit', async () => {
  const oldRead = pause()
  const called = pause()
  const writes = []
  const f = detailFixture(async () => {
    called.resolve()
    return oldRead.promise
  })
  const sync = load('src/core/syncSourceList.ts', {
    '@/core/songlist': f,
    '@/utils/data': {},
    '@/core/leaderboard': {},
    './list': { setFetchingListStatus() {}, overwriteListMusics: (_id, list) => writes.push(list) },
    '@/utils/log': { log: { error() {} } },
    '@/utils/debugLog': { logListHead() {} },
  }).default
  const request = sync({ id: 'local', name: 'copy', source: 'wy', sourceListId: '12' })
  await called.promise
  f.markPlaylistDetailStale('wy', '12')
  oldRead.resolve(detailResult(['removed']))
  await assert.rejects(request, /发生修改/)
  assert.deepEqual(writes, [])
})

test('force refresh can replace a passive request but coalesces with the same forced refresh', async () => {
  const first = pause()
  const second = pause()
  let calls = 0
  const f = detailFixture(() => [first, second][calls++].promise)
  const passive = f.getListDetail('12', 'wy', 1)
  const stale = assert.rejects(passive, /已失效/)
  const newer = f.getListDetail('12', 'wy', 1, true)
  const all = f.getListDetailAll('wy', '12', true)
  assert.equal(calls, 2)
  second.resolve(detailResult([2]))
  assert.equal((await newer).list[0].id, 2)
  assert.equal((await all)[0].id, 2)
  first.resolve(detailResult([1]))
  await stale
})

test('account changes and writes invalidate in-flight detail and cannot mix snapshots across pages', async () => {
  for (const changed of ['account', 'write']) {
    const oldSecond = pause()
    const secondStarted = pause()
    const ids = Array.from({ length: 30 }, (_, i) => i + 1)
    const seen = []
    const f = detailFixture(async (_source, _id, page) => {
      seen.push(page)
      if (seen.length === 1) return detailResult(ids, 1, 31)
      if (seen.length === 2) { secondStarted.resolve(); return oldSecond.promise }
      return detailResult([99])
    })
    const old = f.getListDetailAll('tx', '12')
    await secondStarted.promise
    assert.deepEqual(seen, [1, 2])
    const stale = assert.rejects(old, /已失效/)
    if (changed === 'account') f.switchAccount()
    else f.clearListDetailCache('tx', 'tx__12')
    const fresh = f.getListDetailAll('tx', '12')
    oldSecond.resolve(detailResult([31], 2, 31))
    await stale
    assert.deepEqual(Array.from(await fresh, song => song.id), [99])
    assert.deepEqual(seen, [1, 2, 1])
  }
})

const businessAccess = (q) => {
  const value = load('src/utils/musicSdk/tx/qqSessionAccess.ts', {
    '@/store/setting/state': { setting: { 'common.tx_cookie': q.get() } },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
  })
  value.bindQQSession(q)
  return value
}

test('business request replays one read after verified renewal; failed replay is not repeated', async () => {
  const q = harness({
    verify: async (cookie) => {
      if (cookie.includes('fake-old')) throw new QQAuthenticationError()
      return { name: 'Fake' }
    },
  })
  const api = businessAccess(q)
  const requests = []
  await assert.rejects(
    api.withQQBusinessAuth(
      q.observe(),
      true,
      async (cookie) => {
        requests.push(cookie)
        return { code: 1000 }
      },
      api.hasQQAuthenticationRejection
    ),
    QQAuthenticationError
  )
  assert.equal(requests.length, 2)
  assert.match(requests[0], /fake-old/)
  assert.match(requests[1], /fake-new/)
  assert.equal(q.writes.length, 1)
})

test('business write is not replayed even when the account can be renewed', async () => {
  const q = harness()
  const api = businessAccess(q)
  let writes = 0
  await assert.rejects(
    api.withQQBusinessAuth(
      q.observe(),
      false,
      async () => {
        writes++
        return { req_0: { data: { retCode: 1000 } } }
      },
      api.hasQQAuthenticationRejection
    ),
    QQAuthenticationError
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(writes, 1)
  assert.equal(q.calls.length, 1)
})

test('business rejection from an old A request cannot affect the new A session', async () => {
  const q = harness()
  const api = businessAccess(q)
  const reply = pause()
  const task = api.withQQBusinessAuth(
    q.observe(),
    true,
    () => reply.promise,
    api.hasQQAuthenticationRejection
  )
  q.replace(payload('23456'))
  q.replace(payload())
  reply.resolve({ code: 1000 })
  await assert.rejects(task, QQAuthenticationError)
  assert.equal(q.calls.length, 0)
})

test('web renewal uses the verified QQ request format and merges sparse or 72-hour credentials', async () => {
  let responseCode = 0
  let innerCode = 0
  let statusCode = 200
  let expiryFields = {}
  let bodySent = ''
  const logs = []
  const { requestQQCredentialRenewal } = load('src/utils/musicSdk/tx/login.ts', {
    'node-forge': {},
    './utils/crypto': {},
    '@/utils/request': {},
    '@/utils/log': { log: {}, txLog: { info: (...args) => logs.push(args.join(' ')) } },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqAuthRequest': {
      postQQAuth: async (_cookie, wire) => {
        bodySent = wire
        return {
          statusCode,
          body: {
            code: responseCode,
            req_0: {
              code: innerCode,
              data: {
                musickey: 'fake-new',
                musickeyCreateTime: NOW / 1000,
                ...expiryFields,
                refresh_token: 'fake-new-refresh==&x=1',
              },
            },
          },
        }
      },
    },
  })
  const id = '90071992547409931234'
  const original =
    payload(id) + '; login_type=1; tmeLoginType=7; misc=x=y&z=1; psrf_musickey_expiresAt=1700002000'
  const result = await requestQQCredentialRenewal(original)
  const { comm, req_0: request } = JSON.parse(bodySent)
  assert.match(bodySent, new RegExp(`"uin":${id},`))
  assert.match(bodySent, new RegExp(`"musicid":${id},`))
  assert.deepEqual(comm, {
    uin: Number(id),
    format: 'json',
    ct: 24,
    cv: 0,
    authst: 'fake-old',
    tmeLoginType: 7,
  })
  assert.equal(request.param.str_musicid, id)
  assert.equal(result.result, 'ok')
  const merged = parseQQCookieCredential(result.cookie)
  assert.equal(merged.musickey, 'fake-new')
  assert.equal(merged.legacyLoginType, 1)
  assert.equal(merged.loginType, 7)
  assert.equal(merged.get('qm_keyst'), 'fake-new')
  assert.equal(merged.get('psrf_qqrefresh_token'), 'fake-new-refresh==&x=1')
  assert.equal(merged.get('psrf_qqaccess_token'), 'fake-access')
  assert.equal(merged.get('misc'), 'x=y&z=1')
  assert.equal(merged.get('psrf_musickey_expiresAt'), '')
  assert.equal((await requestQQCredentialRenewal(payload(id))).result, 'ok')
  assert.equal(JSON.parse(bodySent).comm.tmeLoginType, 2)
  expiryFields = { keyExpiresIn: 259200 }
  const timed = await requestQQCredentialRenewal(original)
  assert.equal(timed.result, 'ok')
  assert.equal(
    parseQQCookieCredential(timed.cookie).get('psrf_musickey_expiresAt'),
    String(NOW / 1000 + 259200)
  )
  expiryFields = { key_expires_in: 259200 }
  const snakeCase = await requestQQCredentialRenewal(original + '; keyExpiresIn=604800; key_expires_in=604800')
  assert.equal(snakeCase.result, 'ok')
  const renewed = parseQQCookieCredential(snakeCase.cookie)
  assert.equal(renewed.get('psrf_musickey_expiresAt'), String(NOW / 1000 + 259200))
  assert.equal(renewed.get('keyExpiresIn'), '')
  assert.equal(renewed.get('key_expires_in'), '')
  assert.equal(qqRenewalDue(snakeCase.cookie, NOW + 258000 * 1000), true)
  // Missing/malformed service issue time is not replaced by Date.now().
  for (const issued of [undefined, 0, NOW, '170000000x', '1700000000.5']) {
    expiryFields = { musickeyCreateTime: issued, keyExpiresIn: 259200 }
    const unknownTime = await requestQQCredentialRenewal(original)
    assert.equal(unknownTime.result, 'ok')
    const unavailable = parseQQCookieCredential(unknownTime.cookie)
    assert.equal(unavailable.get('psrf_musickey_createtime'), '')
    assert.equal(unavailable.get('psrf_musickey_expiresAt'), '')
    assert.equal(unavailable.get('key_expires_in'), '259200')
    assert.equal(qqMusicKeyExpiry(unavailable), undefined)
    assert.equal(qqRenewalDue(unknownTime.cookie, NOW + 2 * 86400000 - 1, NOW), false)
    assert.equal(qqRenewalDue(unknownTime.cookie, NOW + 2 * 86400000, NOW), true)
  }
  expiryFields = {}
  assert.match(logs[0], /qq_refresh_reply status=key_received login=qq code=0/)
  assert.ok(logs[0].includes('old_key=' + expectedKeyId('fake-old')))
  assert.ok(logs[0].includes('received_key=' + expectedKeyId('fake-new')))
  assert.doesNotMatch(logs.join('\n'), /fake-(old|new|refresh|access)/)
  responseCode = 2001
  assert.equal((await requestQQCredentialRenewal(original)).result, 'rejected')
  responseCode = 0
  innerCode = 80105
  assert.equal((await requestQQCredentialRenewal(original)).result, 'rejected')
  innerCode = undefined
  assert.equal((await requestQQCredentialRenewal(original)).result, 'unknown')
  statusCode = 503
  responseCode = 2001
  assert.equal((await requestQQCredentialRenewal(original)).result, 'unknown')
})

test('QQ web renewal rejects a mismatched account, malformed key, or changed OpenID', async () => {
  const q = payload('12345') + '; login_type=1'
  let data
  const { requestQQCredentialRenewal } = load('src/utils/musicSdk/tx/login.ts', {
    'node-forge': {},
    './utils/crypto': {},
    '@/utils/request': {},
    '@/utils/log': { log: {}, devLog: () => {} },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqAuthRequest': {
      postQQAuth: async () => ({
        statusCode: 200,
        body: { code: 0, req_0: { code: 0, data } },
      }),
    },
  })
  for (const invalid of [
    { musickey: 'fake-new', str_musicid: '12346' },
    { musickey: 'fake-new', musicid: Number.MAX_SAFE_INTEGER + 1 },
    { musickey: 'fake-new', openid: 'fake-other-account' },
    { musickey: 'bad;value' },
    { musickey: '0' },
  ]) {
    data = invalid
    assert.equal((await requestQQCredentialRenewal(q)).result, 'unknown')
  }
  data = { musickey: 'new-fake', str_musicid: '12345', openid: 'fake-open' }
  assert.equal((await requestQQCredentialRenewal(q)).result, 'ok')
})

test('web auth transport rejects redirects and does not log server or network secret', async () => {
  let requested
  let statusCode = 302
  const { postQQAuth } = load('src/utils/musicSdk/tx/qqAuthRequest.ts', {
    '../../request': {},
    'rn-fetch-blob': {
      config: (options) => ({
        fetch: async (...args) => {
          requested = { options, args }
          if (statusCode === 0) throw new Error('fake-explicit-secret')
          return {
            info: () => ({ status: statusCode }),
            json: () => assert.fail('redirect body must not parse'),
          }
        },
      }),
    },
  })
  assert.equal((await postQQAuth('fake-cookie', '{}')).statusCode, 302)
  assert.equal(requested.options.followRedirect, false)
  assert.equal(requested.args[1], 'https://u.y.qq.com/cgi-bin/musicu.fcg')
  statusCode = 0
  await assert.rejects(
    postQQAuth('fake-cookie', '{}'),
    (error) => /请求失败/.test(error.message) && !error.message.includes('fake-explicit-secret')
  )
})

test('QQ Cookie header is injected once and only for the genuine HTTPS authority', async () => {
  const { handleRequestData } = load(
    'src/utils/request.js',
    {
      'react-native-background-timer': {},
      './message': {},
      './musicSdk/options': {},
      pako: {},
      '@/store/setting/state': {
        setting: { 'common.tx_cookie': 'uin=12345; qqmusic_key=fake-default' },
      },
      '@/utils/cookie': {},
      './musicSdk/tx/qqCookie': txCookieModule,
      '@/utils/log': {},
    },
    {},
    '\nexport { handleRequestData }'
  )
  const real = await handleRequestData('https://u.y.qq.com/cgi-bin/musicu.fcg', {
    headers: { cookie: 'uin=2; qm_keyst=old', COOKIE: 'uin=5; qm_keyst=exact==&p=1' },
  })
  const keys = Object.keys(real.headers).filter((name) => name.toLowerCase() === 'cookie')
  assert.deepEqual(keys, ['Cookie'])
  assert.equal(real.headers.Cookie, 'uin=5; qm_keyst=exact==&p=1')
  const implicit = await handleRequestData('https://u.y.qq.com:443/cgi-bin/musicu.fcg', {})
  assert.match(implicit.headers.Cookie, /fake-default/)
  for (const url of [
    'https://u.y.qq.com:443@attacker.example/',
    'https://u.y.qq.com.attacker.example/',
    'https://wrong.example/?https://u.y.qq.com/',
    'http://u.y.qq.com/',
  ]) {
    assert.equal((await handleRequestData(url, {})).headers.Cookie, undefined)
  }
})

test('web identity accepts only an authenticated self-profile response, not an empty success envelope', async () => {
  const cookie = payload('90071992547409931234') + '; login_type=1; tmeLoginType=2'
  let body = { code: 0 }
  let wire
  const { default: user } = load('src/utils/musicSdk/tx/user.ts', {
    '@/core/platformPlaylistRequests': playlistRequestModule,
    '../../request': {},
    './utils/crypto': {},
    '@/utils/log': {},
    '@/utils/accountInfo': {
      extractAccountInfo: (profile) => ({ name: profile.nick, avatar: '' }),
    },
    './login': { parseQQCookieCredential },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqSessionAccess': { hasQQAuthenticationRejection: (value) => value?.code === 1000 },
    './qqAuthRequest': {
      postQQAuth: async (captured, text) => {
        assert.equal(captured, cookie)
        wire = text
        return { statusCode: 200, body }
      },
    },
    './musicSearch': {},
  })
  await assert.rejects(user.getUserInfo(cookie), /用户信息验证失败/)
  body = { code: 1000 }
  await assert.rejects(user.getUserInfo(cookie), QQAuthenticationError)
  body = {
    code: 0,
    req_0: { code: 0, data: { info: { nick: 'Sample', uin: '90071992547409931234' } } },
  }
  const profile = await user.getUserInfo(cookie)
  assert.equal(profile.uin, '90071992547409931234')
  assert.equal(profile.name, 'Sample')
  assert.match(wire, /"uin":90071992547409931234/)
  assert.equal(JSON.parse(wire).comm.tmeLoginType, 2)
  body.req_0.data.info.uin = 'o090071992547409931234'
  assert.equal((await user.getUserInfo(cookie)).uin, '90071992547409931234')
  for (const mismatched of ['12', 'o0012']) {
    body.req_0.data.info.uin = mismatched
    await assert.rejects(user.getUserInfo(cookie), QQAuthenticationError)
  }
})

test('mixed QQ cookie checks the original legacy profile, but renewed-key mode sends the MusicKey', async () => {
  const cookie = payload('12345') + '; p_skey=fake-skey; login_type=1'
  const requests = []
  const { default: user } = load('src/utils/musicSdk/tx/user.ts', {
    '@/core/platformPlaylistRequests': playlistRequestModule,
    '../../request': {
      httpFetch: (url, options) => {
        requests.push([url, options])
        return { promise: Promise.resolve({ statusCode: 200, body: { code: 0 } }) }
      },
    },
    './utils/crypto': {},
    '@/utils/log': {},
    '@/utils/accountInfo': { extractAccountInfo: () => ({ name: 'Fake', avatar: '' }) },
    './login': { parseQQCookieCredential },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqSessionAccess': { hasQQAuthenticationRejection: (body) => body?.code === 1000 },
    './qqAuthRequest': {
      postQQAuth: async (captured, wire) => {
        assert.equal(captured, cookie)
        requests.push(JSON.parse(wire))
        return { statusCode: 200, body: { code: 1000 } }
      },
    },
    './musicSearch': {},
  })
  assert.equal((await user.getUserInfo(cookie)).name, 'Fake')
  assert.match(requests[0][0], /fcg_get_profile_homepage[.]fcg$/)
  assert.equal(requests[0][1].params.cid, '205360838')
  await assert.rejects(user.getUserInfo(cookie, 'renewed-key'), QQAuthenticationError)
  assert.equal(requests[1].req_0.method, 'GetLoginUserInfo')
  assert.equal(requests[1].comm.tmeLoginType, 2)
})

test('phone identity uses the upstream fixed type for vip_login_base', async () => {
  const cookie =
    'uin=12345; qm_keyst=fake-key; refresh_key=fake-refresh; login_type=0; tmeLoginType=2'
  const requests = []
  const { default: user } = load('src/utils/musicSdk/tx/user.ts', {
    '@/core/platformPlaylistRequests': playlistRequestModule,
    '../../request': {},
    './utils/crypto': { zzcSign: async () => 'fake-sign' },
    '@/utils/log': {},
    '@/utils/accountInfo': { extractAccountInfo: () => ({ name: 'Phone', avatar: '' }) },
    './login': {
      createQQDevice: () => ({}),
      getQQQimei: async () => ({}),
      buildQQComm: (_device, _qimei, credential) => ({ tmeLoginType: credential.loginType }),
    },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqSessionAccess': { hasQQAuthenticationRejection: () => false },
    './qqAuthRequest': {
      postQQAuth: async (sentCookie, wire) => {
        assert.equal(sentCookie, cookie)
        requests.push(JSON.parse(wire))
        return { statusCode: 200, body: { code: 0, req_0: { code: 0, data: { uin: '12345' } } } }
      },
    },
    './musicSearch': {},
  })
  assert.equal((await user.getUserInfo(cookie)).uin, '12345')
  assert.equal(requests.length, 1)
  assert.equal(requests[0].req_0.method, 'vip_login_base')
  assert.equal(requests[0].comm.tmeLoginType, 1)
})

test('phone renewal uses the upstream legacy field with a fallback to 2', async () => {
  const requests = []
  let returnedType
  const { requestQQCredentialRenewal } = load('src/utils/musicSdk/tx/login.ts', {
    'node-forge': require('node-forge'),
    './utils/crypto': { zzcSign: async () => 'fake-sign' },
    '@/utils/request': {
      httpFetch: () => ({
        promise: Promise.resolve({ body: { data: { q16: 'fake16', q36: 'fake36' } } }),
      }),
    },
    '@/utils/log': { log: {}, devLog() {} },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqAuthRequest': {
      postQQAuth: async (_cookie, wire) => {
        requests.push(JSON.parse(wire))
        return {
          statusCode: 200,
          body: {
            code: 0,
            req_0: { code: 0, data: { musickey: 'fake-renewed', loginType: returnedType } },
          },
        }
      },
    },
  })
  for (const [typeFields, replyType, savedType] of [
    ['login_type=1; tmeLoginType=7', undefined, 1],
    ['login_type=0; tmeLoginType=7', undefined, 2],
    ['tmeLoginType=7', 3, 3],
  ]) {
    returnedType = replyType
    const cookie = 'uin=12345; qm_keyst=fake-key; refresh_key=fake-refresh; ' + typeFields
    const renewed = await requestQQCredentialRenewal(cookie)
    assert.equal(renewed.result, 'ok')
    const refreshed = parseQQCookieCredential(renewed.cookie)
    assert.equal(refreshed.legacyLoginType, savedType)
    assert.equal(refreshed.get('tmeLoginType'), '7')
  }
  assert.deepEqual(
    requests.map(({ comm }) => comm.tmeLoginType),
    [1, 2, 2]
  )
  for (const { req_0: request } of requests) {
    assert.equal(request.method, 'Login')
    assert.equal(request.param.loginMode, 2)
  }
})

test('signed QQ recommendations use login_type, not the separate web type', async () => {
  const requests = []
  const { buildQQComm } = load('src/utils/musicSdk/tx/login.ts', {
    'node-forge': {},
    './utils/crypto': {},
    '@/utils/request': {},
    '@/utils/log': {},
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqAuthRequest': {},
  })
  for (const fields of ['login_type=1; tmeLoginType=7', 'tmeLoginType=7']) {
    const cookie = payload() + '; ' + fields
    const { default: dailyRec } = load('src/utils/musicSdk/tx/dailyRec.js', {
      '../../request': {
        httpFetch: (_, { body, headers }) => {
          assert.equal(headers.Cookie, cookie)
          requests.push(body)
          return {
            promise: Promise.resolve({
              statusCode: 200,
              body: { code: 0, req_0: { code: 0, data: { tracks: [{ mid: 'fake-song' }] } } },
            }),
          }
        },
      },
      '@/store/setting/state': { setting: { 'common.tx_cookie': cookie } },
      '../../index': {},
      '@/utils/musicSdk/utils': { formatSingerName: () => '' },
      './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
      './qqSessionAccess': businessAccess(harness({ original: cookie })),
      './songList': {},
      './utils/crypto': { zzcSign: async () => 'fake-sign' },
      './login': {
        parseQQCookieCredential,
        buildQQComm,
        getQQAuthContext: async () => ({ device: {}, qimei: {} }),
      },
      '@/utils/log': {},
    })
    assert.equal((await dailyRec.getGuessRecommend()).list.length, 1)
    // UrlGetVkey uses this same helper directly with the parsed Cookie.
    assert.equal(
      buildQQComm({}, {}, parseQQCookieCredential(cookie)).tmeLoginType,
      fields.startsWith('login_type') ? 1 : 0
    )
  }
  assert.deepEqual(
    requests.map(({ comm }) => comm.tmeLoginType),
    [1, 0]
  )
})

test('web background checks skip fresh keys but authentication rejection can still trigger renewal', async () => {
  const fresh = payload('12345', 'fake-old', NOW)
  let checks = 0
  const q = harness({
    original: fresh,
    verify: async () => {
      checks++
      throw new QQAuthenticationError()
    },
    renew: async () => ({ result: 'unknown' }),
  })
  await Promise.all([q.run('foreground'), q.run('startup')])
  assert.equal(checks, 0)
  assert.equal(q.calls.length, 0)
  await q.run('authFailure')
  assert.equal(checks, 1)
  assert.equal(q.calls.length, 1)
  q.advance(QQ_RETRY_BACKOFF)
  await q.run('foreground')
  assert.equal(q.calls.length, 2)
})

for (const [source, cookie, expectedType, loginSource] of [
  ['web explicit', payload('12345', 'fake-key', NOW) + '; login_type=1; tmeLoginType=2', 2],
  ['web missing field', payload('12345', 'fake-key', NOW) + '; login_type=1', 0],
  ['web invalid field', payload('12345', 'fake-key', NOW) + '; login_type=1; tmeLoginType=bogus', 0],
  ['web explicit zero', payload('12345', 'fake-key', NOW) + '; login_type=1; tmeLoginType=0', 0],
  ['native', 'uin=12345; qqmusic_key=fake-key; refresh_key=fake-refresh; login_type=3; tmeLoginType=2', 3],
  ['unclassified pasted cookie without explicit type', 'uin=12345; qqmusic_key=fake-key; login_type=3', 0],
  ['native default', 'uin=12345; qqmusic_key=fake-key; refresh_key=fake-refresh; tmeLoginType=2', 0],
  ['explicit web source without refresh fields', 'uin=12345; qm_keyst=fake-key; login_type=1', 0, 'web'],
  ['explicit native source without refresh key', 'uin=12345; qm_keyst=fake-key; login_type=1; tmeLoginType=2', 1, 'native'],
]) test(`QQ signed library reads and writes the login type for ${source}`, async () => {
  const access = businessAccess(harness({ original: cookie, loginSource }))
  const calls = []
  const signedBodies = []
  let remoteLiked = true
  const log = { warn() {}, error() {} }
  const { default: user } = load('src/utils/musicSdk/tx/user.ts', {
    '@/core/platformPlaylistRequests': playlistRequestModule,
    '../../request': {
      httpFetch: (_, { body, headers }) => {
        assert.equal(headers.Cookie, cookie)
        assert.ok(signedBodies.includes(JSON.stringify(body)))
        calls.push([body.req_0.method, body.comm.tmeLoginType])
        let data
        switch (body.req_0.method) {
          case 'GetPlaylistByUin':
            data = {
              v_playlist: [
                { tid: 99, dirId: 201, dirName: 'Liked', songCount: 1 },
                { tid: 50, dirId: 10, dirName: 'Created', songCount: 1 },
              ],
            }
            break
          case 'CgiGetDiss':
            data = { songlist: remoteLiked ? [{ id: 42, title: 'Track' }] : [], dirinfo: { dirid: 201, songCount: Number(remoteLiked) } }
            break
          case 'CgiGetPlaylistFavInfo':
            data = { v_list: [], total: 0 }
            break
          case 'CgiGetAlbumFavInfo':
            data = { v_album: [], total: 0 }
            break
          case 'AddSonglist':
          case 'DelSonglist': {
            const { dirId, tid, v_songInfo } = body.req_0.param
            assert.equal(dirId, 201)
            assert.equal(tid, 99)
            assert.equal(JSON.stringify(v_songInfo), '[{"songId":42,"songType":13}]')
            remoteLiked = body.req_0.method === 'AddSonglist'
            data = { retCode: 0, result: { dirId: 201 } }
            break
          }
          default:
            throw new Error('Unexpected QQ method')
        }
        return {
          promise: Promise.resolve({
            statusCode: 200,
            body: { code: 0, req_0: { code: 0, data } },
          }),
        }
      },
    },
    './utils/crypto': {
      zzcSign: async (text) => {
        signedBodies.push(text)
        return 'fake-sign'
      },
    },
    '@/utils/log': { log, txLog: log },
    '@/utils/accountInfo': {},
    './login': { parseQQCookieCredential },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqSessionAccess': access,
    './qqAuthRequest': {},
    './musicSearch': {},
  })
  const playlists = await user.getUserPlaylists()
  const liked = await user.getFavSongs()
  await user.getFavPlaylists()
  await user.getFavAlbums()
  remoteLiked = false
  assert.equal(await user.likeSong('42', true), true)
  assert.equal(await user.likeSong('42', false), true)
  assert.deepEqual(calls, [
    ['GetPlaylistByUin', expectedType],
    ['CgiGetDiss', expectedType],
    ['CgiGetPlaylistFavInfo', expectedType],
    ['CgiGetAlbumFavInfo', expectedType],
    ['GetPlaylistByUin', expectedType],
    ['AddSonglist', expectedType],
    ['GetPlaylistByUin', expectedType],
    ['DelSonglist', expectedType],
  ])
  assert.equal(playlists.find((p) => p.isFavorites).name, 'Liked')
  assert.equal(playlists.find((p) => !p.isFavorites).name, 'Created')
  assert.equal(liked.list[0].mid, '42')
  if (liked.list[0].songmid) assert.equal(qqTrackIdentity.getQQLikedSongKey({ songmid: liked.list[0].songmid }), '42')
})

test('QQ songlist write log records confirmed and rejected replies against the actual request key only', async () => {
  const q = harness()
  const logs = []
  let code = 0
  const { default: user } = load('src/utils/musicSdk/tx/user.ts', {
    '../../request': { httpFetch: (_url, { body }) => {
      assert.equal(body.comm.authst, 'fake-old')
      return { promise: Promise.resolve({ statusCode: 200, body: {
        code: 0, req_0: { code, data: { retCode: 0, result: { dirId: 44 } } },
      } }) }
    } },
    './utils/crypto': { zzcSign: async () => 'fake-sign' },
    '@/utils/log': { txLog: { info: (...args) => logs.push(args.join(' ')), warn() {} } },
    '@/utils/accountInfo': {},
    './qqDiss': {},
    './qqAuthRequest': {},
    './login': { parseQQCookieCredential },
    './qqCookie': txCookieModule,
    './qqSessionAccess': businessAccess(q),
    './qqTrackIdentity': qqTrackIdentity,
    './musicSearch': {},
  })
  const req = { req_0: { method: 'AddSonglist', module: 'music.musicasset.PlaylistDetailWrite', param: { dirId: 44 } } }
  await user.sendSignedRequest(req)
  code = 80105
  await user.sendSignedRequest(req)
  await user.sendSignedRequest({ req_0: { method: 'GetPlaylistByUin', module: 'music.musicasset.PlaylistBaseRead' } })
  assert.equal(logs.length, 2)
  assert.match(logs[0], /method=AddSonglist status=confirmed http=200 outer=0 inner=0 ret=0/)
  assert.match(logs[1], /method=AddSonglist status=failed http=200 outer=0 inner=80105 ret=0/)
  assert.ok(logs.every((line) => line.includes('key=' + expectedKeyId('fake-old'))))
  assert.doesNotMatch(logs.join('\n'), /fake-(old|refresh|access)/)
})

const loadQQReadRetry = (q, request, delay = (resume) => resume()) => {
  const calls = []
  const delays = []
  const logs = []
  const { default: user } = load('src/utils/musicSdk/tx/user.ts', {
    '../../request': {
      httpFetch: (_url, { headers }) => ({
        promise: call('legacy', headers.Cookie).then((body) => ({ statusCode: 200, body })),
      }),
    },
    './utils/crypto': {},
    '@/utils/log': { txLog: { warn: (message) => logs.push(message) } },
    '@/utils/accountInfo': {},
    './login': { parseQQCookieCredential },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqSessionAccess': businessAccess(q),
    './qqAuthRequest': {},
    './musicSearch': {},
  }, {
    setTimeout(resume, ms) {
      delays.push(ms)
      delay(resume)
    },
  })
  const call = async (method, cookie) => {
    calls.push({ method, cookie })
    return request(calls.length)
  }
  user.sendSignedRequest = ({ req_0 }, snapshot) => call(req_0.method, snapshot.cookie)
  return { user, calls, delays, logs }
}

test('all five QQ reads share four attempts, and logs count from 1 through 4', async () => {
  for (const [read, method, legacy] of [
    ['getUserPlaylists', 'legacy', true],
    ['getUserPlaylists', 'GetPlaylistByUin'],
    ['getCreatedPlaylists', 'GetPlaylistByUin'],
    ['getFavSongs', 'CgiGetDiss'],
    ['getFavPlaylists', 'CgiGetPlaylistFavInfo'],
    ['getFavAlbums', 'CgiGetAlbumFavInfo'],
  ]) {
    const q = harness(legacy ? { original: payload() + '; skey=fake-skey' } : {})
    const { user, calls, delays, logs } = loadQQReadRetry(q, () => ({ code: 50 }))
    await assert.rejects(user[read](), /获取.*失败/)
    assert.deepEqual(calls.map((call) => call.method), [method, method, method, method])
    assert.deepEqual(delays, [200, 200, 200])
    if (!legacy)
      assert.deepEqual(logs.map((line) => line.match(/attempt=.*$/)?.[0]),
        [1, 2, 3, 4].map((n) => 'attempt=' + n + ' maxAttempts=4'))
  }
})

test('QQ owned reads keep the same retry budget after switching to the signed route', async () => {
  const q = harness({
    original: payload() + '; skey=fake-skey',
    renew: async () => ({ result: 'ok', cookie: payload('12345', 'fake-rotated') }),
  })
  const { user, calls, delays, logs } = loadQQReadRetry(q, () => ({ code: 50 }), (resume) => {
    if (calls.length === 1) void q.run('hourly').then(resume)
    else resume()
  })
  await assert.rejects(user.getUserPlaylists(), /获取用户自建歌单失败/)
  assert.deepEqual(calls.map(({ method }) => method),
    ['legacy', 'GetPlaylistByUin', 'GetPlaylistByUin', 'GetPlaylistByUin'])
  assert.deepEqual(delays, [200, 200, 200])
  assert.deepEqual(logs.map((line) => line.match(/attempt=.*$/)?.[0]),
    [2, 3, 4].map((n) => 'attempt=' + n + ' maxAttempts=4'))
})

test('QQ read retry stops on auth rejection, account switch before backoff, or switch during backoff', async () => {
  for (const timing of ['auth', 'before', 'during']) {
    const q = harness()
    const { user, calls, delays } = loadQQReadRetry(q, () => {
      if (timing === 'auth') throw new QQAuthenticationError()
      if (timing === 'before') q.replace(payload('23456'))
      return { code: 50 }
    }, (resume) => {
      q.replace(payload('23456'))
      q.replace(payload())
      resume()
    })
    await assert.rejects(user.getFavAlbums(),
      timing === 'before' ? /获取收藏专辑失败/ : QQAuthenticationError)
    assert.equal(calls.length, 1)
    assert.deepEqual(delays, timing === 'during' ? [200] : [])
  }
})

test('QQ read retry picks up a same-account rotated Cookie while backoff is pending', async () => {
  const q = harness()
  const first = q.observe()
  const { user, calls, delays } = loadQQReadRetry(q, (n) => n === 1
    ? { code: 50 }
    : { code: 0, req_0: { code: 0, data: { v_list: [] } } }, (resume) => {
    void q.run('hourly').then(resume)
  })
  await user.getFavAlbums()
  assert.deepEqual(delays, [200])
  assert.deepEqual(calls.map(({ cookie }) => cookie), [first.cookie, q.observe().cookie])
  assert.notEqual(q.observe().cookie, first.cookie)
  assert.equal(q.observe().accountVersion, first.accountVersion)
})

test('QQ login source follows a same-account renewal but replacing the login source invalidates pending work', async () => {
  const q = harness({ loginSource: 'web' })
  const original = q.observe()
  assert.equal(original.loginSource, 'web')
  assert.equal((await q.run('hourly')).rotated, true)
  const renewed = q.observe()
  assert.equal(renewed.loginSource, 'web')
  assert.equal(renewed.accountVersion, original.accountVersion)
  q.setLoginSource('native')
  assert.equal(q.observe().loginSource, 'native')
  assert.notEqual(q.observe().accountVersion, renewed.accountVersion)
})

const loadQQPlaylistDetail = (mode, data, reqCode = 0, pageFor = () => data) => {
  const requests = []
  const payloads = []
  const cookie = mode === 'signed' ? 'uin=12345; qqmusic_key=fake' : 'uin=12345; skey=fake'
  const envelope = { code: reqCode, data }
  const { default: sdk } = load(
    'src/utils/musicSdk/tx/songList.js',
    {
      './user': {
        sendSignedRequest: async (payload) => {
          requests.push('signed')
          payloads.push(JSON.parse(JSON.stringify(payload)))
          return { code: 0, req_0: { ...envelope, data: pageFor(payload.req_0.param.song_begin) } }
        },
      },
      './login': { parseQQCookieCredential },
      '../../request': {
        httpFetch: (url, options) => {
          const legacy = Boolean(options.body?.req_1)
          requests.push(legacy ? 'legacy' : 'web')
          if (legacy) return { promise: Promise.resolve({ statusCode: 200, body: { code: 0, req_1: envelope } }) }
          const payload = JSON.parse(new URL(url).searchParams.get('data'))
          payloads.push(payload)
          assert.equal(options.headers.Cookie, cookie)
          assert.equal(options.headers.Referer, 'https://y.qq.com/')
          const req_0 = mode === 'legacy' ? { code: 4 } : { ...envelope, data: pageFor(payload.req_0.param.song_begin) }
          return { promise: Promise.resolve({ statusCode: 200, body: { code: 0, req_0 } }) }
        },
      },
      '../../index': { decodeName: (s) => s, formatPlayTime: () => '', formatPlayCount: () => '' },
      '../utils': { pickAuthorAvatar: () => '', formatSingerName: () => '' },
      './quality_detail': {
        getBatchMusicQualityInfo: (songs) => {
          assert.ok(songs.length, 'Empty playlists must not fetch song quality')
          return { promise: Promise.resolve({}) }
        },
      },
      './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
      './qqSessionAccess': businessAccess(harness({ original: cookie })),
      '@/utils/log': { log: { warn: () => {} } },
    },
    { console: { log: () => {} } }
  )
  return { sdk, requests, payloads }
}

for (const mode of ['signed', 'web', 'legacy']) {
  test(`QQ ${mode} opens a confirmed empty playlist without reporting failure`, async () => {
    const { sdk, requests } = loadQQPlaylistDetail(mode, {
      songlist: [],
      total_song_num: mode === 'web' ? '0' : 0,
      dirinfo: { title: 'Empty playlist' },
    })
    const playlist = await sdk.getListDetail('987654', 1)
    assert.equal(playlist.list.length, 0)
    assert.equal(playlist.total, 0)
    assert.equal(playlist.info.name, 'Empty playlist')
    assert.deepEqual(requests, mode === 'legacy' ? ['web', 'legacy'] : [mode])
  })
}

test('QQ does not report an empty playlist when songs were expected or the request failed', async () => {
  for (const mode of ['signed', 'web', 'legacy']) {
    for (const [data, code] of [
      [{ songlist: [], total_song_num: 10 }, 0],
      [{ total_song_num: 0 }, 0],
      [{ songlist: [], total_song_num: 0 }, 4],
    ]) {
      const { sdk } = loadQQPlaylistDetail(mode, data, code)
      await assert.rejects(sdk.getListDetail('987654', 1), /获取QQ歌单详情失败/)
    }
  }
})

test('QQ keeps the original song mapping for a populated playlist', async () => {
  const { sdk, requests } = loadQQPlaylistDetail('signed', {
    songlist: [{ id: 42, mid: 'track-42', title: 'One track', album: { name: '', mid: '' } }],
    total_song_num: 1,
    dirinfo: { title: 'Populated playlist' },
  })
  const playlist = await sdk.getListDetail('987654', 1)
  assert.equal(playlist.total, 1)
  assert.equal(playlist.list[0].songId, 42)
  assert.deepEqual(requests, ['signed'])
})

test('signed and web QQ details send the same CgiGetDiss payloads and map the same multi-page result', async () => {
  const first = {
    songlist: [{ id: 42, mid: 't42', title: 'First', album: { name: '', mid: '' } }],
    total_song_num: 2,
    dirinfo: { title: 'Paged', picurl: 'cover', creator: { nick: 'Creator' }, host_nick: 'Host', desc: 'One<br>Two' },
  }
  const second = { songlist: [{ id: 43, mid: 't43', title: 'Second', album: { name: '', mid: '' } }] }
  const pageFor = (offset) => offset === 0 ? first : second
  const signed = loadQQPlaylistDetail('signed', first, 0, pageFor)
  const web = loadQQPlaylistDetail('web', first, 0, pageFor)
  const signedResult = await signed.sdk.getListDetail('12345')
  const webResult = await web.sdk.getListDetail('12345')
  assert.deepEqual(signed.requests, ['signed', 'signed'])
  assert.deepEqual(web.requests, ['web', 'web'])
  const payload = (begin, num) => ({
    comm: { ct: 24, cv: 1800 },
    req_0: {
      module: 'music.srfDissInfo.DissInfo',
      method: 'CgiGetDiss',
      param: {
        disstid: 12345, dirid: 0, tag: !begin, song_begin: begin, song_num: num,
        userinfo: !begin, orderlist: !begin, onlysonglist: Boolean(begin),
      },
    },
  })
  assert.deepEqual(signed.payloads, [payload(0, 999999), payload(1, 100)])
  assert.deepEqual(web.payloads, signed.payloads)
  assert.equal(JSON.stringify(webResult), JSON.stringify(signedResult))
  assert.deepEqual(Array.from(signedResult.list, ({ songId }) => songId), [42, 43])
  assert.equal(signedResult.total, 2)
  assert.equal(signedResult.info.name, 'Paged')
  assert.equal(signedResult.info.author, 'Creator')
  assert.equal(signedResult.info.desc, 'One\nTwo')
})

test('QQ detail handles complete pages and rejects repetitions, missing pages, and moving totals', async () => {
  const entry = (id) => ({ id, mid: 'track-' + id, title: 'track', album: { name: '', mid: '' } })
  const first = { songlist: [entry(1)], total_song_num: 2, dirinfo: { title: 'Paged' } }
  const offsets = []
  const complete = loadQQPlaylistDetail('signed', first, 0, (offset) => {
    offsets.push(offset)
    return offset === 0 ? first : { songlist: [entry(2)], total_song_num: 2 }
  })
  const detail = await complete.sdk.getListDetail('12345', 1)
  assert.deepEqual(Array.from(detail.list, (track) => track.songId), [1, 2])
  assert.deepEqual(offsets, [0, 1])
  for (const bad of [undefined, first, { songlist: [entry(2)], total_song_num: 3 }]) {
    const { sdk } = loadQQPlaylistDetail('signed', first, 0, (offset) => offset === 0 ? first : bad)
    await assert.rejects(sdk.getListDetail('12345', 1), /获取QQ歌单详情失败/)
  }
})

const playlistStore = (q, user, initial = [], platformMocks = {}) => {
  const events = []
  const tracksCommitted = []
  const config = []
  const { default: state, getCachedOwnedPlaylist } = load('src/store/user/state.ts', {})
  state.tx_subscribed_playlists = initial
  const storeEvent = new Proxy(
    {
      on: (name, listener) => {
        if (name === 'configUpdated') config.push(listener)
      },
    },
    {
      get(target, key) {
        return (
          target[key] ??
          (() => {
            if (key === 'txSubscribedPlaylistsChanged') events.push(true)
          })
        )
      },
    }
  )
  const globals = {
    global: {
      state_event: storeEvent,
      app_event: { playlist_tracks_committed: (...event) => tracksCommitted.push(event) },
    },
  }
  const settings = platformMocks.settings ?? {}
  const session = load('src/core/platformPlaylistSession.ts', {
    '@/store/setting/state': { __esModule: true, default: { setting: settings } },
    '@/utils/musicSdk/tx/qqSessionAccess': businessAccess(q),
  })
  const requests = {
    ...playlistRequestModule,
    playlistRequests: playlistRequestModule.createPlaylistRequests(),
  }
  const actions = load(
    'src/store/user/action.ts',
    { './state': { __esModule: true, default: state } },
    globals
  )
  const core = load(
    'src/core/platformPlaylists.ts',
    {
      '@/store/user/action': actions,
      '@/core/songlist': { resetPlatformPlaylistDetail: () => {} },
      '@/utils/log': { log: { warn() {} } },
      '@/store/user/state': { __esModule: true, default: state },
      '@/utils/musicSdk/tx/user': {
        __esModule: true,
        default: {
          getUserPlaylists: async () => [],
          getFavPlaylists: async () => ({ list: [] }),
          getFavSongs: async () => ({ list: [], total: 0 }),
          getAllFavAlbums: async () => [],
          ...user,
        },
      },
      '@/utils/musicSdk/wy/user': {
        __esModule: true,
        default: {
          getUid: async () => '17',
          getUserPlaylists: async () => [],
          getLikedSongList: async () => [],
          getAllSublist: async () => [],
          getAllSubAlbumList: async () => [],
          ...platformMocks.wy,
        },
      },
      '@/utils/musicSdk/kg/utils/api': platformMocks.kg ?? {},
      './platformPlaylistSession': session,
      './platformPlaylistRequests': requests,
    },
    globals
  )
  core.observePlatformPlaylistAccounts()
  return { ...core, ...session, ...actions, state, getCachedOwnedPlaylist, events, tracksCommitted, config, requests }
}

test('refresh after QQ playlist creation includes both groups and reads all favorite pages', async () => {
  const pages = []
  const local = playlistStore(harness(), {
    getUserPlaylists: async () => [{ id: '10', isCollected: false, name: 'New playlist' }],
    getFavPlaylists: async (page, size) => {
      pages.push([page, size])
      return { list: [{ id: String(20 + page), isCollected: true }], hasMore: page === 1, total: 2 }
    },
  })
  await local.refreshPlatformPlaylists('tx')
  assert.deepEqual(pages, [
    [1, 30],
    [2, 30],
  ])
  assert.deepEqual(
    Array.from(local.state.tx_subscribed_playlists, (p) => p.id),
    ['tx__10', 'tx__21', 'tx__22']
  )
  assert.equal(local.events.length, 2)
})

test('a failed complete refresh keeps existing QQ favorites', async () => {
  const favorite = { id: 'tx__23', isCollected: true }
  const local = playlistStore(
    harness(),
    {
      getUserPlaylists: async () => [{ id: '12', isCollected: false }],
      getFavPlaylists: async () => {
        throw new Error('connection failed')
      },
    },
    [favorite]
  )
  const existing = local.state.tx_subscribed_playlists
  assert.equal(existing[0], favorite)
  await assert.rejects(local.refreshPlatformPlaylists('tx'), /connection failed/)
  assert.deepEqual(Array.from(local.state.tx_subscribed_playlists, (p) => p.id), ['tx__12', 'tx__23'])
  assert.equal(local.state.tx_subscribed_playlists[1], favorite)
  assert.equal(local.events.length, 1)
})

test('late QQ playlist refresh does not publish data from an account that was replaced', async () => {
  const q = harness()
  const created = pause()
  const local = playlistStore(q, {
    getUserPlaylists: () => created.promise,
    getFavPlaylists: async () => ({ list: [], total: 0 }),
  })
  const refresh = local.refreshPlatformPlaylists('tx')
  q.replace(payload('23456'))
  created.resolve([{ id: '12', isCollected: false }])
  assert.equal(await refresh, undefined)
  assert.equal(local.state.tx_subscribed_playlists.length, 0)
  assert.equal(local.events.length, 0)
})

test('deleting or uncollecting a QQ playlist updates the intended group and notifies the UI', () => {
  const folder = { id: 'tx__12', isCollected: false }
  const collected = { id: 'tx__12', isCollected: true }
  const liked = { id: 'tx__99', isCollected: false, isFavorites: true }
  const local = playlistStore(harness(), {}, [folder, collected, liked])
  local.removeTxSubscribedPlaylist('12', false)
  assert.deepEqual(Array.from(local.state.tx_subscribed_playlists), [collected, liked])
  local.removeTxSubscribedPlaylist('tx__12', true)
  assert.deepEqual(Array.from(local.state.tx_subscribed_playlists), [liked])
  local.removeTxSubscribedPlaylist('12', true)
  assert.equal(local.events.length, 2)
})

const pendingPlaylistWrite = (q, { state, getCachedOwnedPlaylist, requests } = {}) => {
  const sent = pause()
  const reply = pause()
  const calls = []
  let directoryReads = 0
  const log = { warn() {}, error() {} }
  const { default: user } = load('src/utils/musicSdk/tx/user.ts', {
    '@/core/platformPlaylistRequests': requests ?? playlistRequestModule,
    ...(state && { '@/store/user/state': { __esModule: true, default: state, getCachedOwnedPlaylist } }),
    '../../request': {
      httpFetch: (_, { body }) => {
        if (body.req_0.method === 'GetPlaylistByUin') {
          directoryReads++
          return {
            promise: Promise.resolve({
              statusCode: 200,
              body: {
                code: 0,
                req_0: { code: 0, data: { v_playlist: [{ tid: 12, dirId: 10 }] } },
              },
            }),
          }
        }
        calls.push(body.req_0.method)
        sent.resolve(body)
        return { promise: reply.promise }
      },
    },
    './utils/crypto': { zzcSign: async () => 'fake-sign' },
    '@/utils/log': { log, txLog: log },
    '@/utils/accountInfo': {},
    './login': { parseQQCookieCredential },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqSessionAccess': businessAccess(q),
    './qqAuthRequest': {},
    './musicSearch': {},
  }, { setTimeout })
  return { user, sent, reply, calls, directoryReads: () => directoryReads }
}

const writeReply = (businessCode = 0, method = '') => ({
  statusCode: 200,
  body: {
    code: 0,
    req_0: {
      code: 0,
      data: {
        retCode: businessCode,
        result: method === 'AddSonglist' && businessCode === 0 ? { dirId: 10 } : businessCode,
      },
    },
  },
})

for (const [method, run] of [
  ['AddPlaylist', (user) => user.createPlaylist('new')],
  ['DelPlaylist', (user) => user.deletePlaylist(10)],
  ['FavPlaylist', (user) => user.favPlaylist(12, true)],
  ['CancelFavPlaylist', (user) => user.favPlaylist(12, false)],
  ['FavAlbum', (user) => user.favAlbum(12, true)],
  ['CancelFavAlbum', (user) => user.favAlbum(12, false)],
  ['AddSonglist', (user) => user.addSongToPlaylist('12', ['200'])],
  ['DelSonglist', (user) => user.removeSongFromPlaylist('12', ['200'])],
]) {
  test(`QQ ${method} accepts a successful in-flight response after same-account renewal, once`, async () => {
    const q = harness({ original: payload() + '; login_type=1; tmeLoginType=2' })
    const original = q.observe()
    const { user, sent, reply, calls } = pendingPlaylistWrite(q)
    const result = run(user)
    const body = await sent.promise
    assert.equal(body.comm.tmeLoginType, 2)
    assert.equal((await q.run('hourly')).rotated, true)
    assert.equal(q.observe().accountVersion, original.accountVersion)
    reply.resolve(writeReply(0, method))
    assert.equal((await result).success, true)
    assert.deepEqual(calls, [method])
  })
}

test('QQ refuses to write an unresolved or unowned target', async () => {
  const q = harness()
  const { user, calls } = pendingPlaylistWrite(q)
  await assert.rejects(user.addSongToPlaylist('404', ['200']), /未写入/)
  await assert.rejects(user.removeSongFromPlaylist('404', ['200']), /未写入/)
  user.getUserPlaylists = async () => [{ id: '12', tid: 12, dirid: 10, isCollected: true }]
  await assert.rejects(user.addSongToPlaylist('12', ['200']), /未写入/)
  assert.deepEqual(calls, [])
})

for (const [method, countField, write] of [
  ['AddSonglist', 'resolvedCount', (user, mids) => user.addSongToPlaylist('12', mids)],
  ['DelSonglist', 'removedCount', (user, mids) => user.removeSongFromPlaylist('12', mids)],
]) test(`QQ ${method} sends all entries in one request, including duplicates, with songType 13`, async () => {
  const { user } = pendingPlaylistWrite(harness())
  user.getUserPlaylists = async () => [{ id: '12', tid: 12, dirid: 10 }]
  const requests = []
  user.sendSignedRequest = async (body) => {
    requests.push(JSON.parse(JSON.stringify(body)))
    return writeReply(0, method).body
  }
  const mids = [...Array.from({ length: 101 }, (_, i) => String(i + 1)), '1']
  const result = await write(user, mids)
  assert.equal(result[countField], 102)
  assert.deepEqual(Array.from(result.confirmedIds), mids)
  assert.equal(result.failedCount, 0)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].req_0.method, method)
  assert.deepEqual(requests[0].req_0.param.v_songInfo, mids.map(id => ({ songId: Number(id), songType: 13 })))
  assert.deepEqual(requests[0].comm, method === 'AddSonglist'
    ? { ct: 11, cv: 14090008, v: 14090008, chid: '10003505', tmeAppID: 'qqmusic' }
    : { ct: 24, cv: 1800 })
})

test('QQ add uses the upstream exact title/artist fallback after retrying the MID lookup', async () => {
  const { user } = pendingPlaylistWrite(harness())
  user.getUserPlaylists = async () => [{ id: '12', tid: 12, dirid: 10 }]
  const fix = { songmid: 'different-mid', songId: 200 }
  const lookups = []
  const writes = []
  user.getSongIdByMid = async (mid) => { lookups.push(mid); return null }
  user.searchSongIdByName = async (name, singer) => {
    assert.equal(name, 'same title')
    assert.equal(singer, 'same artist')
    return fix
  }
  user.sendSignedRequest = async (body) => {
    writes.push(JSON.parse(JSON.stringify(body)))
    return writeReply(0, 'AddSonglist').body
  }
  const result = await user.addSongToPlaylist('12', ['missing-mid'], {
    'missing-mid': { name: 'same title', singer: 'same artist' },
  })
  assert.deepEqual(lookups, ['missing-mid', 'missing-mid'])
  assert.deepEqual(writes[0].req_0.param.v_songInfo, [{ songId: 200, songType: 13 }])
  assert.deepEqual(JSON.parse(JSON.stringify(result.fixedSongs)), [{ oldMid: 'missing-mid', fix }])
})

for (const [action, method] of [['add', 'AddSonglist'], ['remove', 'DelSonglist']]) {
  for (const mode of ['timeout', 'missing outer code', 'missing node code', 'missing retCode', 'empty response', ...(action === 'add' ? ['wrong directory'] : [])]) {
    test(`QQ ordinary playlist ${action} rejects ${mode} without reading back or retrying`, async () => {
      const { user } = pendingPlaylistWrite(harness())
      user.getUserPlaylists = async () => [{ id: '12', tid: 12, dirid: 10 }]
      let writes = 0
      let reads = 0
      user.sendSignedRequest = async ({ req_0 }) => {
        writes++
        assert.equal(req_0.method, method)
        if (mode === 'timeout') throw new Error('timeout')
        if (mode === 'empty response') return undefined
        const data = { retCode: 0, result: { dirId: mode === 'wrong directory' ? 20 : 10 } }
        if (mode === 'missing retCode') delete data.retCode
        return {
          ...(mode !== 'missing outer code' && { code: 0 }),
          req_0: { ...(mode !== 'missing node code' && { code: 0 }), data },
        }
      }
      user.getPlaylistDetail = async () => {
        reads++
        return { id: '12', songs: action === 'add' ? [{ id: '200' }] : [], songCount: action === 'add' ? 1 : 0 }
      }
      const write = action === 'add' ? user.addSongToPlaylist('12', ['200']) : user.removeSongFromPlaylist('12', ['200'])
      await assert.rejects(write, /结果未确认/)
      assert.equal(writes, 1)
      assert.equal(reads, 0)
    })
  }
}

for (const like of [true, false]) {
  test(`QQ favorite ${like ? 'add' : 'remove'} accepts an explicit reply without reading the song list`, async () => {
    const { user } = pendingPlaylistWrite(harness())
    user.getUserPlaylists = async () => [{ id: '12', tid: 12, dirid: 201 }]
    const requests = []
    user.getPlaylistDetail = async () => { throw new Error('unexpected playlist read') }
    user.sendSignedRequest = async ({ req_0 }) => {
      requests.push(req_0.method)
      assert.equal(req_0.param.dirId, 201)
      assert.equal(req_0.param.tid, 12)
      assert.equal(req_0.param.v_songInfo[0].songType, 13)
      return { code: 0, req_0: { code: 0, data: { retCode: 0, ...(like && { result: { dirId: 201 } }) } } }
    }
    assert.equal(await user.likeSong('200', like), true)
    assert.deepEqual(requests, [like ? 'AddSonglist' : 'DelSonglist'])
  })
}

test('QQ like rejects an unresolved owned directory and a directory response from a switched account', async () => {
  for (const mode of ['collected', 'missing tid', 'switch']) {
    const q = harness()
    const { user, calls } = pendingPlaylistWrite(q)
    user.getUserPlaylists = async () => {
      if (mode === 'switch') q.replace(payload('23456'))
      return [{ dirid: 201, tid: mode === 'missing tid' ? 0 : 12, isCollected: mode === 'collected' }]
    }
    await assert.rejects(user.likeSong('200', true), mode === 'switch' ? QQAuthenticationError : /未找到/)
    assert.deepEqual(calls, [])
  }
})

for (const [outer, inner, business] of [[80105, 0, 0], [0, 80105, 0], [0, 0, 80105]]) {
  test(`QQ favorite explicit rejection ${outer}/${inner}/${business} neither reads back nor retries`, async () => {
    const { user } = pendingPlaylistWrite(harness())
    user.getUserPlaylists = async () => [{ id: '12', tid: 12, dirid: 201 }]
    const requests = []
    user.sendSignedRequest = async ({ req_0 }) => {
      requests.push(req_0.method)
      return { code: outer, req_0: { code: inner, data: { retCode: business } } }
    }
    await assert.rejects(user.likeSong('200', true), /错误码: 80105/)
    assert.deepEqual(requests, ['AddSonglist'])
  })
}

for (const like of [true, false]) {
  for (const mode of ['timeout', 'missing outer code', 'missing node code', 'missing retCode', 'empty response', ...(like ? ['wrong directory'] : [])]) {
    test(`QQ favorite ${like ? 'add' : 'remove'} rejects ${mode} without reading back or retrying`, async () => {
      const { user } = pendingPlaylistWrite(harness())
      user.getUserPlaylists = async () => [{ id: '12', tid: 12, dirid: 201 }]
      const requests = []
      user.sendSignedRequest = async ({ req_0 }) => {
        requests.push(req_0.method)
        if (mode === 'timeout') throw new Error('timeout')
        if (mode === 'empty response') return undefined
        const data = { retCode: 0, result: { dirId: mode === 'wrong directory' ? 20 : 201 } }
        if (mode === 'missing retCode') delete data.retCode
        return {
          ...(mode !== 'missing outer code' && { code: 0 }),
          req_0: { ...(mode !== 'missing node code' && { code: 0 }), data },
        }
      }
      await assert.rejects(user.likeSong('200', like), /结果未确认/)
      assert.deepEqual(requests, [like ? 'AddSonglist' : 'DelSonglist'])
    })
  }
}

test('reply to QQ playlist creation is discarded after switching away and back', async () => {
  const q = harness()
  const { user, sent, reply, calls } = pendingPlaylistWrite(q)
  const result = user.createPlaylist('new')
  await sent.promise
  q.replace(payload('23456'))
  q.replace(payload())
  reply.resolve(writeReply())
  await assert.rejects(result, QQAuthenticationError)
  assert.deepEqual(calls, ['AddPlaylist'])
})

test('QQ playlist write rejected by the server after renewal is not replayed', async () => {
  const q = harness()
  const { user, sent, reply, calls } = pendingPlaylistWrite(q)
  const result = user.deletePlaylist(10)
  await sent.promise
  assert.equal((await q.run('hourly')).rotated, true)
  reply.resolve(writeReply(1000))
  await assert.rejects(result, QQAuthenticationError)
  assert.deepEqual(calls, ['DelPlaylist'])
  assert.equal(q.calls.length, 1)
})

const tick = () => new Promise((resolve) => setImmediate(resolve))

const trackChangesFixture = (emit = () => {}, markPlaylistDetailStale = () => {}) => load('src/core/playlistTrackChanges.ts', {
  './songlist': { markPlaylistDetailStale },
  './syncSourceList': { getSourceListIdentity: (source, id) =>
    String(id).replace(new RegExp('^' + source + '__'), '') },
  '@/store/user/state': { kg_subscribed_playlists: [{ id: 'global-kg-id', listid: 12 }] },
  '@/utils/musicSdk/tx/qqTrackIdentity': qqTrackIdentity,
}, { global: { app_event: { playlist_updated: emit } } })

const playlistSong = (id, source = 'tx') => ({ id: source + '_' + id, source, meta: { songId: id } })

test('confirmed writes locally patch all matching linked replicas in order without fetching a platform list', async () => {
  const list = { id: 'local', source: 'tx', sourceListId: 'tx__12' }
  const other = { id: 'other', source: 'tx', sourceListId: 'tx__13' }
  const copy = { ...list, id: 'copy' }
  const pending = pause()
  const snapshots = new Map([[list.id, [playlistSong('1')]], [other.id, [playlistSong('5')]], [copy.id, []]])
  const events = new Map()
  let accountVersion = 1
  const trackChanges = trackChangesFixture((change) => events.get('playlist_updated')(change))
  const init = load('src/core/init/common.ts', {
    '@/store/player/state': { musicInfo: { pic: '' } },
    '@/components/common/ImageBackground': {},
    '@/core/common': {},
    '@/utils/nativeModules/utils': { setImmersiveFullscreen() {}, setSystemBarsVisibility() {} },
    '@/core/platformPlaylists': { initPlatformUserData() {} },
    '@/store/list/state': { userList: [list, other, copy] },
    '@/core/playlistTrackChanges': trackChanges,
    '@/core/platformPlaylistSession': {
      capturePlaylistAccount: source => ({ source, accountVersion }),
      isCurrentPlaylistAccount: account => account.accountVersion === accountVersion,
    },
    '@/utils/log': { log: { error() {} } },
    '@/utils/nativeModules/musicRecognition': {},
  }, { global: { state_event: { on() {} }, app_event: { on: (key, cb) => events.set(key, cb) },
    list_event: { async editListMusics(id, edit) {
      await pending.promise
      const next = edit(snapshots.get(id))
      if (next) snapshots.set(id, next)
    } },
  } }).default
  await init({})
  const write = trackChanges.publishPlaylistTrackChanges
  const encode = id => snapshots.get(id).map(song => song.id).join(',')
  write({ source: 'tx', listId: '12', added: [playlistSong('2')] })
  write({ source: 'tx', listId: '12', removed: [playlistSong('1')] })
  pending.resolve()
  await tick()
  assert.equal(encode('local'), 'tx_2')
  assert.equal(encode('copy'), 'tx_2')
  assert.equal(encode('other'), 'tx_5')
  write({ source: 'tx', listId: '12', added: [playlistSong('3')] })
  accountVersion++
  await tick()
  assert.equal(encode('local'), 'tx_2')
})


test('Mine and add-song demand load only the current platform; same-account renewal does not reload', async () => {
  const settings = {
    'common.wy_cookie': 'MUSIC_U=test',
    'common.kg_cookie': 'userid=7; token=test',
  }
  const calls = []
  const q = harness()
  const local = playlistStore(
    q,
    {
      getUserPlaylists: async () => {
        calls.push('tx-owned')
        return [{ id: '10' }]
      },
      getFavPlaylists: async () => {
        calls.push('tx-collected')
        return { list: [{ id: '11', isCollected: true }] }
      },
      getFavSongs: async () => ({ list: [], total: 0, hasMore: false }),
      getAllFavAlbums: async () => [],
    },
    [],
    {
      settings,
      wy: {
        getUid: async () => '4',
        getUserPlaylists: async () => {
          calls.push('wy')
          return [
            { id: 18, userId: 4 },
            { id: 19, userId: 5 },
          ]
        },
      },
      kg: {
        getUserPlaylists: async () => {
          calls.push('kg')
          return {
            success: true,
            data: { createdList: [{ id: '20' }], collectedList: [{ id: '21', isCollected: true }] },
          }
        },
      },
    }
  )
  const dependencies = new Map()
  let slot = ''
  const { useOnDemandPlatformPlaylists: useLoad } = load('src/store/user/hook.ts', {
    '@/core/qqHeart': {},
    '@/utils/musicSdk/tx/qqTrackIdentity': qqTrackIdentity,
    react: {
      useEffect(run, deps) {
        const old = dependencies.get(slot)
        if (!old || deps.some((value, i) => value !== old[i])) {
          dependencies.set(slot, deps)
          run()
        }
      },
    },
    './state': { __esModule: true, default: local.state },
    '@/core/platformPlaylistSession': local,
    '@/core/platformPlaylists': local,
    '@/store/setting/hook': { useSettingValue: (key) => settings[key] },
    '@/utils/log': { log: { warn() {} } },
  })
  slot = 'mine'
  useLoad('tx', { active: false, refreshDirectory: true })
  await tick()
  assert.deepEqual(calls, [])
  useLoad('tx', { refreshDirectory: true })
  await tick()
  assert.deepEqual(calls, ['tx-owned', 'tx-collected'])
  assert.equal(local.state.tx_subscribed_playlists.length, 2)
  await q.run('hourly')
  for (const config of local.config) config(['common.tx_cookie'])
  useLoad('tx', { refreshDirectory: true })
  await tick()
  assert.equal(calls.length, 2)
  useLoad('tx', { active: false, refreshDirectory: true })
  useLoad('tx', { active: true, refreshDirectory: true })
  await tick()
  assert.deepEqual(calls, ['tx-owned', 'tx-collected', 'tx-owned', 'tx-collected'])
  useLoad('kg')
  await tick()
  assert.deepEqual(calls, ['tx-owned', 'tx-collected', 'tx-owned', 'tx-collected', 'kg'])
  assert.equal(local.state.kg_subscribed_playlists.length, 2)
  slot = 'add'
  useLoad('wy')
  await tick()
  assert.deepEqual(calls, ['tx-owned', 'tx-collected', 'tx-owned', 'tx-collected', 'kg', 'wy'])
  assert.equal(local.state.wy_subscribed_playlists.length, 2)
})

test('refresh in progress is shared; an old completion cannot clear its post-write replacement', async () => {
  const first = pause()
  const second = pause()
  let requests = 0
  const q = harness()
  const existing = { id: 'tx__12', isCollected: false }
  const local = playlistStore(
    q,
    {
      getUserPlaylists: () => (++requests === 1 ? first.promise : second.promise),
      getFavPlaylists: async () => ({ list: [] }),
      deletePlaylist: async () => ({ success: true }),
    },
    [existing]
  )
  const r1 = local.refreshPlatformPlaylists('tx')
  const joined = local.refreshPlatformPlaylists('tx')
  await tick()
  await local.deletePlatformPlaylist(
    local.capturePlaylistAccount('tx'),
    { id: '12', dirid: 10 },
    false
  )
  assert.equal(local.state.tx_subscribed_playlists.length, 0)
  const r2 = local.refreshPlatformPlaylists('tx')
  assert.notEqual(r2, r1)
  await tick()
  first.resolve([{ id: '12' }])
  await Promise.all([r1, joined])
  assert.equal(local.state.tx_subscribed_playlists.length, 0)
  const secondJoined = local.refreshPlatformPlaylists('tx')
  second.resolve([{ id: '22' }])
  await Promise.all([r2, secondJoined])
  assert.deepEqual(
    Array.from(local.state.tx_subscribed_playlists, (p) => p.id),
    ['tx__22']
  )
  assert.equal(requests, 2)
})

for (const collected of [false, true]) {
  test(
    'playlist ' +
      (collected ? 'uncollect' : 'delete') +
      ' only mutates the list after acknowledged success',
    async () => {
      const server = pause()
      let reply = server.promise
      const q = harness()
      const entry = { id: 'tx__12', dirid: 10, isCollected: collected }
      const local = playlistStore(
        q,
        {
          deletePlaylist: () => reply,
          favPlaylist: () => reply,
        },
        [entry]
      )
      const account = local.capturePlaylistAccount('tx')
      const pending = local.deletePlatformPlaylist(account, entry, collected)
      const failed = assert.rejects(pending, /rejected/)
      assert.equal(local.state.tx_subscribed_playlists[0], entry)
      server.reject(new Error('rejected'))
      await failed
      assert.equal(local.state.tx_subscribed_playlists[0], entry)
      reply = Promise.resolve({ success: true })
      assert.equal(await local.deletePlatformPlaylist(account, entry, collected), true)
      assert.equal(local.state.tx_subscribed_playlists.length, 0)
    }
  )
}

test('creation invalidates the previous read and immediately loads both groups', async () => {
  const old = pause()
  let reads = 0
  const q = harness()
  const local = playlistStore(q, {
    createPlaylist: async () => ({ success: true }),
    getUserPlaylists: () => (++reads === 1 ? old.promise : Promise.resolve([{ id: '20' }])),
    getFavPlaylists: async () => ({ list: [{ id: '22', isCollected: true }] }),
  })
  const obsolete = local.refreshPlatformPlaylists('tx')
  await tick()
  assert.equal(
    await local.createPlatformPlaylist(local.capturePlaylistAccount('tx'), 'New', assert.fail),
    true
  )
  await tick()
  assert.deepEqual(
    Array.from(local.state.tx_subscribed_playlists, (p) => p.id),
    ['tx__20', 'tx__22']
  )
  old.resolve([{ id: '19' }])
  await obsolete
  assert.deepEqual(
    Array.from(local.state.tx_subscribed_playlists, (p) => p.id),
    ['tx__20', 'tx__22']
  )
  assert.equal(reads, 2)
})

test('switch and logout clear old lists; an A response cannot land after A→B→A', async () => {
  const old = pause()
  const q = harness()
  let calls = 0
  const local = playlistStore(
    q,
    {
      getUserPlaylists: () => (++calls === 1 ? old.promise : Promise.resolve([{ id: '22' }])),
      getFavPlaylists: async () => ({ list: [] }),
    },
    [{ id: 'tx__12' }]
  )
  const previous = local.refreshPlatformPlaylists('tx')
  await tick()
  for (const cookie of [payload('23456'), payload()]) {
    q.replace(cookie)
    for (const cfg of local.config) cfg(['common.tx_cookie'])
    assert.equal(local.state.tx_subscribed_playlists.length, 0)
  }
  await local.refreshPlatformPlaylists('tx')
  old.resolve([{ id: '12' }])
  await previous
  assert.deepEqual(
    Array.from(local.state.tx_subscribed_playlists, (p) => p.id),
    ['tx__22']
  )
  q.replace('')
  for (const cfg of local.config) cfg(['common.tx_cookie'])
  assert.equal(local.state.tx_subscribed_playlists.length, 0)
  await local.refreshPlatformPlaylists('tx')
  assert.equal(calls, 2)
})

test('NetEase renewal leaves the account version stable; a late renewal cannot restore a logged-out session', () => {
  const settings = { 'common.wy_cookie': 'MUSIC_U=old' }
  const local = playlistStore(harness(), {}, [], { settings })
  const start = local.capturePlaylistAccount('wy')
  const update = (cookie) => {
    settings['common.wy_cookie'] = cookie
    for (const cfg of local.config) cfg(['common.wy_cookie'])
  }
  assert.equal(
    local.applyWyPlaylistSessionRotation(start, 'MUSIC_U=new', () => update('MUSIC_U=new')),
    true
  )
  assert.equal(local.capturePlaylistAccount('wy').version, start.version)
  update('')
  assert.equal(
    local.applyWyPlaylistSessionRotation(start, 'MUSIC_U=late', () => update('MUSIC_U=late')),
    false
  )
  assert.equal(settings['common.wy_cookie'], '')
})

test('foreground cold boot keeps the original QQ preload scope without blocking playback', async () => {
  const pending = pause()
  const q = harness()
  const calls = []
  const settings = {
    'common.wy_cookie': 'MUSIC_U=fixture',
    'common.kg_cookie': 'userid=7; token=fixture',
  }
  const mark = (name, value) => async () => {
    calls.push(name)
    await pending.promise
    return value
  }
  const local = playlistStore(
    q,
    {
      getUserPlaylists: mark('qq-owned', [{ id: '10' }]),
      getFavPlaylists: mark('qq-collected', { list: [{ id: '11', isCollected: true }] }),
      getFavSongs: mark('qq-likes', { list: [{ mid: '42' }] }),
      getAllFavAlbums: mark('qq-albums', [{ id: '41' }]),
    },
    [],
    {
      settings,
      wy: {
        getUid: mark('wy-identity', '7'),
        getUserPlaylists: mark('wy-playlists', [{ id: 7 }]),
        getLikedSongList: mark('wy-likes', [7]),
        getAllSublist: mark('wy-artists', [{ id: 8 }]),
        getAllSubAlbumList: mark('wy-albums', [{ id: 9 }]),
      },
      kg: {
        getUserPlaylists: mark('kg-playlists', {
          success: true,
          data: { createdList: [{ id: 'kg_9', isFavorites: true }], collectedList: [] },
        }),
        getPlaylistSongs: mark('kg-likes', {
          success: true,
          data: { list: [{ hash: 'kg-liked' }] },
        }),
      },
    }
  )
  const playing = { queue: ['original-next'], musicInfo: { pic: '' } }
  const modeled = load(
    'src/core/init/common.ts',
    {
      '@/store/player/state': { __esModule: true, default: playing },
      '@/components/common/ImageBackground': {},
      '@/core/common': {},
      '@/utils/nativeModules/utils': { setImmersiveFullscreen() {}, setSystemBarsVisibility() {} },
      '@/core/platformPlaylists': local,
      '@/store/list/state': {},
      '@/core/list': {},
      '@/core/playlistTrackChanges': {},
      '@/core/platformPlaylistSession': {},
      '@/utils/log': {},
      '@/utils/nativeModules/musicRecognition': {},
    },
    { global: { state_event: { on() {} }, app_event: { on() {} } } }
  ).default
  await modeled(settings)
  await tick()
  assert.deepEqual(Array.from(playing.queue), ['original-next'])
  const expected = [
    'qq-owned',
    'qq-likes',
    'qq-albums',
    'wy-identity',
    'wy-artists',
    'wy-albums',
    'kg-playlists',
  ]
  assert.deepEqual(calls.slice().sort(), expected.sort())
  assert.equal(local.state.tx_subscribed_playlists.length, 0)
  pending.resolve()
  await tick()
  assert.equal(calls.filter((x) => x === 'wy-identity').length, 1)
  for (const call of ['wy-likes', 'wy-playlists', 'kg-likes']) assert(calls.includes(call))
  assert.deepEqual(
    Array.from(local.state.tx_subscribed_playlists, (p) => p.id),
    ['tx__10']
  )
  assert(local.state.wy_liked_song_ids.has('7'))
  assert(local.state.kg_liked_song_ids.has('kg-liked'))
  await q.run('hourly')
  for (const cfg of local.config) cfg(['common.tx_cookie'])
  await tick()
  assert.equal(calls.filter((x) => x.startsWith('qq-')).length, 3)
  await local.refreshPlatformPlaylists('tx')
  assert.equal(calls.filter((x) => x === 'qq-collected').length, 1)
  assert.deepEqual(
    Array.from(local.state.tx_subscribed_playlists, (p) => p.id),
    ['tx__10', 'tx__11']
  )
})

const mineSource = new URL('../../src/screens/Home/Vertical/MyPage.tsx', import.meta.url)
const mineAst = ts.createSourceFile('MyPage.tsx', readFileSync(mineSource, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const findMineDemand = (node) => {
  if (ts.isCallExpression(node) && node.expression.getText(mineAst) === 'useOnDemandPlatformPlaylists')
    return node.getText(mineAst)
  return ts.forEachChild(node, findMineDemand)
}
const mountMineDirectory = (local) => {
  let previous
  const { useOnDemandPlatformPlaylists } = load('src/store/user/hook.ts', {
    '@/core/qqHeart': {},
    '@/utils/musicSdk/tx/qqTrackIdentity': qqTrackIdentity,
    react: {
      useEffect(run, deps) {
        if (!previous || deps.some((value, i) => value !== previous[i])) {
          previous = deps
          run()
        }
      },
    },
    './state': { __esModule: true, default: local.state },
    '@/core/platformPlaylistSession': local,
    '@/core/platformPlaylists': local,
    '@/store/setting/hook': { useSettingValue() {} },
    '@/utils/log': { log: { warn() {} } },
  })
  const entry = findMineDemand(mineAst)
  assert.ok(entry, 'MyPage must invoke the real demand hook')
  return (mineActive) => runInNewContext(entry, { mineActive, source: 'tx', useOnDemandPlatformPlaylists })
}

test('opening Mine while cold QQ owned preload is pending joins it and loads collected only', async () => {
  const pending = pause()
  const calls = []
  const local = playlistStore(harness(), {
    getUserPlaylists: () => { calls.push('owned'); return pending.promise },
    getFavPlaylists: async () => {
      calls.push('collected')
      return { list: [{ id: '21', isCollected: true }] }
    },
    getFavSongs: async () => { calls.push('likes'); return { list: [], total: 0 } },
    getAllFavAlbums: async () => { calls.push('albums'); return [] },
  })
  const mine = mountMineDirectory(local)
  local.initPlatformUserData()
  mine(false)
  await tick()
  assert.deepEqual(calls, ['owned', 'likes', 'albums'])
  mine(true)
  mine(true)
  await tick()
  assert.deepEqual(calls, ['owned', 'likes', 'albums', 'collected'])
  assert.deepEqual(Array.from(local.state.tx_subscribed_playlists, (p) => p.id), ['tx__21'])
  pending.resolve([{ id: '10' }])
  await tick()
  mine(true)
  await tick()
  assert.deepEqual(calls, ['owned', 'likes', 'albums', 'collected'])
  assert.deepEqual(Array.from(local.state.tx_subscribed_playlists, (p) => p.id), ['tx__10', 'tx__21'])
})

test('a later Mine opening refreshes both directories, but only manual refresh reloads all resources', async () => {
  const calls = { owned: 0, collected: 0, likes: 0, albums: 0 }
  const local = playlistStore(harness(), {
    getUserPlaylists: async () => { calls.owned++; return [] },
    getFavPlaylists: async () => {
      if (++calls.collected === 1) throw new Error('collections not available')
      return { list: [], total: 0 }
    },
    getFavSongs: async () => { calls.likes++; return { list: [], total: 0 } },
    getAllFavAlbums: async () => {
      if (++calls.albums === 1) throw new Error('albums not available')
      return []
    },
  })
  const mine = mountMineDirectory(local)
  local.initPlatformUserData()
  await tick()
  assert.deepEqual(calls, { owned: 1, collected: 0, likes: 1, albums: 1 })
  mine(true)
  await tick()
  assert.deepEqual(calls, { owned: 2, collected: 1, likes: 1, albums: 1 })
  mine(true)
  await tick()
  assert.deepEqual(calls, { owned: 2, collected: 1, likes: 1, albums: 1 })
  mine(false)
  mine(true)
  await tick()
  assert.deepEqual(calls, { owned: 3, collected: 2, likes: 1, albums: 1 })
  await local.refreshPlatformLibrary('tx')
  assert.deepEqual(calls, { owned: 4, collected: 3, likes: 2, albums: 2 })
})

test('a failed or unfinished likes load is not marked ready; the first good read marks it ready', async () => {
  let likes = 0
  const local = playlistStore(harness(), {
    getFavSongs: async () => {
      likes++
      return { list: [{ mid: 'liked' }], hasMore: false }
    },
    getAllFavAlbums: async () => [],
  })
  assert.equal(likes, 0)
  const account = local.capturePlaylistAccount('tx')
  assert.equal(local.arePlatformLikesReady(account), false)
  const loading = local.ensurePlatformLikes(account)
  assert.equal(local.arePlatformLikesReady(account), false)
  assert.equal(await loading, true)
  assert.equal(local.arePlatformLikesReady(account), true)
  assert.equal(local.state.tx_liked_song_ids.has('liked'), true)
  assert.equal(await local.ensurePlatformLikes(account), true)
  assert.equal(likes, 1)
})

const wyWriteHarness = (httpFetch) => {
  const settings = { 'common.wy_cookie': 'MUSIC_U=account-a' }
  const local = playlistStore(harness(), {}, [], { settings })
  const update = (cookie) => {
    settings['common.wy_cookie'] = cookie
    for (const handler of local.config) handler(['common.wy_cookie'])
  }
  const sdk = load(
    'src/utils/musicSdk/wy/user.js',
    {
      '@/core/platformPlaylistSession': local,
      '@/utils/cookie': { sanitizeCookie: (cookie) => cookie },
      '../../request': { httpFetch },
      './utils/crypto': { weapi: (body) => body },
      './utils': {},
      '@/utils/data': {},
      '@/utils/tools': {},
      '@/utils/log': {},
      '@/utils/wyRenewal': {},
      '@/store/setting/state': { __esModule: true, default: { setting: settings } },
      '@/store/user/action': local,
      '@/utils/accountInfo': {},
    },
    { setTimeout }
  ).default
  return { ...local, sdk, update }
}
const wyOk = { statusCode: 200, body: { code: 200 } }

for (const [operation, invoke] of [
  ['like', (sdk, account) => sdk.likeSong(42, true, account)],
  ['unlike', (sdk, account) => sdk.likeSong(42, false, account)],
  ['add tracks', (sdk, account) => sdk.manipulatePlaylistTracks('add', 12, [42], account)],
  ['remove tracks', (sdk, account) => sdk.manipulatePlaylistTracks('del', 12, [42], account)],
  ['favorite', (sdk, account) => sdk.subPlaylist(12, true, account)],
  ['album', (sdk, account) => sdk.subAlbum(31, true, account)],
  ['follow', (sdk, account) => sdk.followSinger(51, false, account)],
]) {
  test(
    'NetEase ' + operation + ' never replays after failure or sends against a stale account',
    async () => {
      let answer = pause()
      const requests = []
      const f = wyWriteHarness((url, options) => {
        requests.push([url, options.headers.cookie])
        return { promise: answer.promise }
      })
      const origin = f.capturePlaylistAccount('wy')
      const attempt = invoke(f.sdk, origin)
      const failure = assert.rejects(attempt, /账号已切换/)
      f.update('MUSIC_U=account-b')
      answer.reject(new Error('offline'))
      await failure
      assert.equal(requests.length, 1)
      assert.equal(requests[0][1], origin.cookie)

      await assert.rejects(invoke(f.sdk, origin), /账号已切换/)
      assert.equal(requests.length, 1)
      answer = pause()
      const current = f.capturePlaylistAccount('wy')
      const reply = invoke(f.sdk, current)
      const stale = assert.rejects(reply, /账号已切换/)
      f.update(origin.cookie)
      f.update(current.cookie)
      answer.resolve(wyOk)
      await stale
      assert.equal(requests.length, 2)
    }
  )
}

test('NetEase playlist code 512 sends only the special replacement, and never after logout', async () => {
  const cases = [false, true]
  for (const logout of cases) {
    const pending = pause()
    const requests = []
    const f = wyWriteHarness((_url, options) => {
      requests.push(JSON.parse(options.form.trackIds))
      return { promise: requests.length === 1 ? pending.promise : Promise.resolve(wyOk) }
    })
    const attempt = f.sdk.manipulatePlaylistTracks('add', 13, [42])
    if (logout) {
      const stale = assert.rejects(attempt, /账号已切换/)
      f.update('')
      pending.resolve({ statusCode: 200, body: { code: 512 } })
      await stale
      assert.deepEqual(requests, [['42']])
    } else {
      pending.resolve({ statusCode: 200, body: { code: 512 } })
      assert.equal((await attempt).code, 200)
      assert.deepEqual(requests, [['42'], ['42', '42']])
    }
  }
})

test('NetEase reads still retry and the credential cannot change their target account', async () => {
  const received = []
  const f = wyWriteHarness((_url, options) => {
    received.push(options.headers.cookie)
    return {
      promise:
        received.length === 1
          ? Promise.reject(new Error('temporary failure'))
          : Promise.resolve({ statusCode: 200, body: { code: 200, data: [{ id: 9 }] } }),
    }
  })
  assert.deepEqual(Array.from(await f.sdk.getAllSubAlbumList()), [{ id: 9 }])
  assert.deepEqual(received, ['MUSIC_U=account-a', 'MUSIC_U=account-a'])
})

const likeActionHarness = async (kg, tx) => {
  const settings = {
    'common.wy_cookie': 'MUSIC_U=account-a',
    ...(tx && { 'common.tx_cookie': payload() }),
    ...(kg && { 'common.kg_cookie': 'userid=7; token=test' }),
  }
  let snapshot = pause()
  let readCount = 0
  const log = { error() {}, warn() {} }
  const q = harness()
  const local = playlistStore(q, tx ?? {}, [], {
    settings,
    kg,
    wy: {
      getLikedSongList: () => {
        readCount++
        return snapshot.promise
      },
    },
  })
  const write = pause()
  const seen = []
  const toasts = []
  const changes = []
  const toast = message => toasts.push(message)
  let clock = 0
  let timerId = 0
  const timers = new Map()
  const heart = load('src/core/qqHeart.ts', {
    '@/core/platformPlaylists': local,
    '@/core/platformPlaylistSession': local,
    '@/core/playlistTrackChanges': { publishPlaylistTrackChanges: change => changes.push(change) },
    '@/store/user/state': { __esModule: true, default: local.state },
    '@/utils/musicSdk/tx/user': { __esModule: true, default: tx ?? {} },
    '@/utils/musicSdk/tx/qqTrackIdentity': qqTrackIdentity,
    '@/utils/tools': { toast },
  }, {
    global: { i18n: { t: (key) => key }, state_event: { txLikedListChanged() {} } },
    setTimeout: (fire, wait) => {
      timers.set(++timerId, { fire, at: clock + wait })
      return timerId
    },
    clearTimeout: id => timers.delete(id),
  })
  const advance = async (ms) => {
    const until = clock + ms
    while (true) {
      const due = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      timers.delete(due[0])
      clock = due[1].at
      due[1].fire()
      await tick()
    }
    clock = until
  }
  const actions = load(
    'src/components/OnlineList/listAction.ts',
    {
      '@/core/platformPlaylists': local,
      '@/core/qqHeart': heart,
      '@/core/playlistTrackChanges': { publishPlaylistTrackChanges() {} },
      '@/config/constant': {},
      '@/core/list': {},
      '@/core/player/player': {},
      '@/core/player/playLater': {},
      '@/core/player/playInfo': {},
      '@/utils/listManage': {},
      '@/core/dislikeList': {},
      '@/store/player/state': {},
      '@/utils/musicSdk': {},
      '@/utils': {},
      '@/utils/request': {},
      '@/utils/musicSdk/wy/musicDetail': {},
      '@/utils/musicSdk/wy/artist': {},
      '@/utils/musicSdk/wy/utils/crypto.js': {},
      '@/navigation': {},
      '@/utils/musicSdk/kg/utils/api': kg ?? {},
      '@/core/platformPlaylistSession': local,
      '@/store/setting/state': { __esModule: true, default: { setting: settings } },
      '@/store/user/state': { __esModule: true, default: local.state },
      '@/store/user/action.ts': local,
      '@/utils/musicSdk/wy/user': {
        __esModule: true,
        default: {
          likeSong: (id, like) => {
            seen.push([id, like])
            return write.promise
          },
        },
      },
      '@/utils/tools': { toast: message => toasts.push(message) },
      '@/utils/log': { log },
    },
    { global: { i18n: { t: (key) => key }, lx: { isEnableLog: false } } }
  )
  return {
    ...local,
    actions,
    heart,
    changes,
    advance,
    switchQQ: q.replace,
    seen,
    toasts,
    settings,
    write,
    first: snapshot,
    replaceRead() {
      snapshot = pause()
      return snapshot
    },
    reads: () => readCount,
  }
}

for (const success of [true, false]) {
  test(
    'actual like action waits for known state and only a confirmed write invalidates a late refresh (' +
      success +
      ')',
    async () => {
      const f = await likeActionHarness()
      const song = { source: 'wy', meta: { songId: 42 } }
      const account = f.capturePlaylistAccount('wy')
      const initial = f.refreshPlatformFavoriteSongs(account)
      const write = f.actions.handleLikeMusic(song)
      await f.actions.handleLikeMusic(song)
      await tick()
      assert.deepEqual(f.seen, [])
      assert.equal(f.reads(), 1)
      f.first.resolve([42])
      await initial
      await tick()
      assert.deepEqual(f.seen, [[42, false]])
      assert(f.state.wy_liked_song_ids.has('42'))

      const reread = f.replaceRead()
      const old = f.refreshPlatformFavoriteSongs(account)
      assert.equal(old, f.refreshPlatformFavoriteSongs(account))
      await tick()
      assert(f.state.wy_liked_song_ids.has('42'))
      if (success) f.write.resolve(wyOk)
      else f.write.reject(new Error('write failed'))
      await write
      reread.resolve([42])
      await old
      assert.equal(f.state.wy_liked_song_ids.has('42'), !success)
    }
  )
}

test('a favorites write invalidates only its own refresh, leaving the other startup reads intact', async () => {
  const albums = pause()
  const playlists = pause()
  const q = harness()
  const f = playlistStore(q, {
    getAllFavAlbums: () => albums.promise,
    getUserPlaylists: () => playlists.promise,
  })
  const account = f.capturePlaylistAccount('tx')
  const first = f.refreshPlatformAlbums('tx')
  assert.equal(f.refreshPlatformAlbums('tx'), first)
  const others = f.refreshPlatformPlaylists('tx')
  await tick()
  assert(f.commitPlatformWrite(account, 'albums', () => f.addTxSubscribedAlbum({ id: 9 })))
  albums.resolve([{ id: 12 }])
  playlists.resolve([{ id: '8' }])
  await Promise.all([first, others])
  assert.deepEqual(
    Array.from(f.state.tx_subscribed_albums, (p) => p.id),
    [9]
  )
  assert.deepEqual(
    Array.from(f.state.tx_subscribed_playlists, (p) => p.id),
    ['tx__8']
  )
})

test('NetEase same-account rotation accepts a successful write without repeating it', async () => {
  const pending = pause()
  const cookies = []
  const f = wyWriteHarness((_url, options) => {
    cookies.push(options.headers.cookie)
    return { promise: pending.promise }
  })
  const original = f.capturePlaylistAccount('wy')
  const write = f.sdk.likeSong(42, false, original)
  assert(
    f.applyWyPlaylistSessionRotation(original, 'MUSIC_U=renewed', () => f.update('MUSIC_U=renewed'))
  )
  pending.resolve(wyOk)
  assert.equal((await write).code, 200)
  assert.deepEqual(cookies, ['MUSIC_U=account-a'])
})

test('a business-loaded owned QQ directory is reused by the SDK, and a song write only invalidates its scoped read', async () => {
  const q = harness()
  let owned = [{ id: '12', tid: 12, dirid: 10, isCollected: false }]
  let albumReply
  let likesReply
  const local = playlistStore(q, {
    getUserPlaylists: async () => owned,
    getFavPlaylists: async () => ({ list: [{ id: '13', tid: 13, dirid: 80, isCollected: true }], total: 1 }),
    getAllFavAlbums: () => albumReply?.promise ?? Promise.resolve([]),
    getFavSongs: () => likesReply?.promise ?? Promise.resolve({ list: [], total: 0, hasMore: false }),
  })
  await local.refreshPlatformPlaylists('tx')
  const sdk = pendingPlaylistWrite(q, local)
  const version = local.capturePlaylistAccount('tx')
  const write = sdk.user.addSongToPlaylist('12', ['200'])
  assert.equal((await sdk.sent.promise).req_0.param.dirId, 10)
  assert.equal(sdk.directoryReads(), 0)
  const playlistsReply = pause()
  owned = playlistsReply.promise
  albumReply = pause()
  likesReply = pause()
  const refreshing = [
    local.refreshPlatformPlaylists('tx'),
    local.refreshPlatformAlbums('tx'),
    local.refreshPlatformFavoriteSongs(version),
  ]
  await tick()
  sdk.reply.resolve(writeReply(0, 'AddSonglist'))
  const result = await write
  assert.equal(result.success, true)
  assert.equal(result.isLikedPlaylist, false)
  assert.equal(local.commitPlatformTracksWrite(version, result.isLikedPlaylist), true)
  playlistsReply.resolve([{ id: '99', isCollected: false }])
  albumReply.resolve([{ id: 'keep-album' }])
  likesReply.resolve({ list: [{ mid: 'keep-like' }], hasMore: false })
  await Promise.all(refreshing)
  assert.deepEqual(Array.from(local.state.tx_subscribed_playlists, (p) => p.id), ['tx__12', 'tx__13'])
  assert.deepEqual(Array.from(local.state.tx_subscribed_albums, (p) => p.id), ['keep-album'])
  assert.deepEqual(Array.from(local.state.tx_liked_song_ids), ['keep-like'])
})

test('QQ ownership falls back to the authenticated directory for a missing, collected or previous-account cache entry', async () => {
  for (const mode of ['missing', 'collected', 'previous-account']) {
    const q = harness()
    const local = playlistStore(q, {
      getUserPlaylists: async () => mode === 'previous-account'
        ? [{ id: '12', tid: 12, dirid: 55, isCollected: false }]
        : [],
      getFavPlaylists: async () => ({
        list: mode === 'collected' ? [{ id: '12', tid: 12, dirid: 55, isCollected: true }] : [],
      }),
    })
    await local.refreshPlatformPlaylists('tx')
    if (mode === 'previous-account') q.replace(payload('22222'))
    const sdk = pendingPlaylistWrite(q, local)
    const write = sdk.user.addSongToPlaylist('12', ['200'])
    assert.equal((await sdk.sent.promise).req_0.param.dirId, 10)
    assert.equal(sdk.directoryReads(), 1)
    sdk.reply.resolve(writeReply(0, 'AddSonglist'))
    assert.equal((await write).success, true)
  }
})

test('QQ like uses the verified owning directory without looking it up twice', async () => {
  const q = harness()
  const local = playlistStore(q, {
    getUserPlaylists: async () => [{ id: '12', tid: 12, dirid: 201, isCollected: false }],
  })
  await local.refreshPlatformPlaylists('tx')
  const sdk = pendingPlaylistWrite(q, local)
  const request = sdk.user.likeSong('200', true)
  const { req_0 } = await sdk.sent.promise
  assert.equal(req_0.param.dirId, 201)
  assert.equal(req_0.param.tid, 12)
  assert.equal(sdk.directoryReads(), 0)
  sdk.reply.resolve({
    statusCode: 200,
    body: { code: 0, req_0: { code: 0, data: { retCode: 0, result: { dirId: 201 } } } },
  })
  assert.equal(await request, true)
})

test('QQ ensure recognizes cold-created and empty complete results, not just a nonempty array', async () => {
  const q = harness()
  let createdCalls = 0
  let favCalls = 0
  const local = playlistStore(q, {
    getUserPlaylists: async () => { createdCalls++; return [] },
    getFavPlaylists: async () => { favCalls++; return { list: [], total: 0 } },
  })
  await local.refreshPlatformPlaylists('tx', undefined, true)
  await local.ensurePlatformPlaylists('tx', true)
  assert.deepEqual([createdCalls, favCalls], [1, 0])
  await Promise.all([local.ensurePlatformPlaylists('tx'), local.ensurePlatformPlaylists('tx')])
  await local.ensurePlatformPlaylists('tx')
  assert.deepEqual([createdCalls, favCalls], [1, 1])
  await local.refreshPlatformPlaylists('tx')
  assert.deepEqual([createdCalls, favCalls], [2, 2])
  q.replace(payload('33333'))
  for (const config of local.config) config(['common.tx_cookie'])
  await local.ensurePlatformPlaylists('tx')
  assert.deepEqual([createdCalls, favCalls], [3, 3])
})

test('QQ directory confirmation, not a stale display flag, scopes direct writes to the likes refresh', async () => {
  const q = harness()
  const lateLikes = pause()
  let likesRequests = 0
  const local = playlistStore(q, {
    getFavSongs: () => ++likesRequests === 1
      ? Promise.resolve({ list: [], total: 0, hasMore: false })
      : lateLikes.promise,
  })
  const sdk = pendingPlaylistWrite(q, local)
  sdk.user.getUserPlaylists = async () => [
    { id: '12', tid: 12, dirid: '201', isCollected: false },
  ]
  const account = local.capturePlaylistAccount('tx')
  await local.refreshPlatformFavoriteSongs(account)
  const refreshing = local.refreshPlatformFavoriteSongs(account)
  const operation = sdk.user.removeSongFromPlaylist('12', ['200'])
  assert.equal((await sdk.sent.promise).req_0.param.dirId, 201)
  sdk.reply.resolve(writeReply(0, 'DelSonglist'))
  const result = await operation
  assert.equal(result.isLikedPlaylist, true)
  assert.equal(local.commitPlatformTracksWrite(account, result.isLikedPlaylist, undefined, {
    likes: { ids: result.confirmedIds, liked: false },
  }), true)
  lateLikes.resolve({ list: [{ mid: 'stale-like' }], hasMore: false })
  await refreshing
  assert.equal(local.state.tx_liked_song_ids.has('stale-like'), false)
  assert.equal(likesRequests, 2)
})

test('actual QQ creation, deletion and collection SDK + business commits preserve other in-flight startup reads', async () => {
  for (const method of ['AddPlaylist', 'DelPlaylist', 'CancelFavPlaylist']) {
    const q = harness()
    const albums = pause()
    const likes = pause()
    let sdk
    const local = playlistStore(q, {
      getAllFavAlbums: () => albums.promise,
      getFavSongs: () => likes.promise,
      createPlaylist: (...args) => sdk.user.createPlaylist(...args),
      deletePlaylist: (...args) => sdk.user.deletePlaylist(...args),
      favPlaylist: (...args) => sdk.user.favPlaylist(...args),
    })
    sdk = pendingPlaylistWrite(q, local)
    const account = local.capturePlaylistAccount('tx')
    const refreshing = [
      local.refreshPlatformFavoriteSongs(account),
      local.refreshPlatformAlbums('tx', account),
    ]
    const write = method === 'AddPlaylist'
      ? local.createPlatformPlaylist(account, 'new', (error) => { throw error })
      : local.deletePlatformPlaylist(account, { id: '12', dirid: 10 }, method === 'CancelFavPlaylist')
    assert.equal((await sdk.sent.promise).req_0.method, method)
    sdk.reply.resolve(writeReply(0, method))
    assert.equal(await write, true)
    albums.resolve([{ id: 'album-after-write' }])
    likes.resolve({ list: [{ mid: 'like-after-write' }], hasMore: false })
    await Promise.all(refreshing)
    assert.deepEqual(Array.from(local.state.tx_subscribed_albums, (p) => p.id), ['album-after-write'])
    assert.deepEqual(Array.from(local.state.tx_liked_song_ids), ['like-after-write'])
  }
})

const qqSongs = (start, count) => Array.from({ length: count }, (_, i) => ({
  id: start + i,
  mid: 'track' + (start + i),
  album: { name: '', mid: '' },
  title: 'Track',
}))

const likesSdk = (q, pageFor) => {
  const offsets = []
  const log = { warn() {}, error() {} }
  const { default: sdk } = load('src/utils/musicSdk/tx/user.ts', {
    '../../request': {
      httpFetch: (_, { body }) => {
        assert.equal(body.req_0.method, 'CgiGetDiss')
        assert.equal(body.req_0.param.dirid, 201)
        const { song_begin: begin, song_num: count } = body.req_0.param
        offsets.push(begin)
        assert.equal(count, 100)
        return {
          promise: Promise.resolve({
            statusCode: 200,
            body: { code: 0, req_0: { code: 0, data: pageFor(begin) } },
          }),
        }
      },
    },
    './utils/crypto': { zzcSign: async () => 'fake-sign' },
    '@/utils/log': { log, txLog: log },
    '@/utils/accountInfo': {},
    './login': { parseQQCookieCredential },
    './qqCookie': txCookieModule,
    './qqTrackIdentity': qqTrackIdentity,
    './qqSessionAccess': businessAccess(q),
    './qqAuthRequest': {},
    './musicSearch': {},
  }, { setTimeout })
  return { sdk, offsets }
}

test('QQ CgiGetDiss handles 100+50 tracks with top-level counts for both favorites and regular details', async () => {
  const pageFor = (begin) => begin === 0
    ? { songlist: qqSongs(1, 100), total_song_num: 150, hasmore: 1, dirinfo: { dirid: 201 } }
    : { songlist: qqSongs(101, 50), hasmore: 0 }
  const q = harness()
  const liked = likesSdk(q, pageFor)
  const local = playlistStore(q, { getFavSongs: (...args) => liked.sdk.getFavSongs(...args) })
  await local.refreshPlatformFavoriteSongs(local.capturePlaylistAccount('tx'))
  assert.deepEqual(liked.offsets, [0, 100])
  assert.equal(local.state.tx_liked_song_ids.size, 150)
  assert.ok(local.state.tx_liked_song_ids.has('150'))
  const offsets = []
  const detail = loadQQPlaylistDetail('signed', pageFor(0), 0, (begin) => {
    offsets.push(begin)
    return pageFor(begin)
  })
  const playlist = await detail.sdk.getListDetail('12345', 1)
  assert.deepEqual(offsets, [0, 100])
  assert.equal(playlist.list.length, 150)
  assert.equal(playlist.total, 150)
})

test('QQ likes preserve prior state if paging is incomplete and use the actual offset for a short page', async () => {
  for (const mode of ['short page', 'early empty', 'repeated', 'changed total']) {
    const q = harness()
    const { sdk, offsets } = likesSdk(q, (begin) => {
      if (begin === 0) return { songlist: qqSongs(1, 80), songnum: '120', hasmore: '1' }
      if (mode === 'early empty') return { songlist: [], hasmore: 0 }
      if (mode === 'repeated') return { songlist: qqSongs(1, 40), hasmore: 0 }
      if (mode === 'changed total') return { songlist: qqSongs(81, 40), total_song_num: 125 }
      return { songlist: qqSongs(81, 40) }
    })
    const local = playlistStore(q, { getFavSongs: (...args) => sdk.getFavSongs(...args) })
    local.state.tx_liked_song_ids.add('previous')
    const attempt = local.refreshPlatformFavoriteSongs(local.capturePlaylistAccount('tx'))
    if (mode === 'short page') {
      await attempt
      assert.equal(local.state.tx_liked_song_ids.size, 120)
      assert.ok(local.state.tx_liked_song_ids.has('120'))
    } else {
      await assert.rejects(attempt, /获取喜欢歌曲失败/)
      assert.deepEqual(Array.from(local.state.tx_liked_song_ids), ['previous'])
    }
    assert.deepEqual(offsets, [0, 80])
  }
})

test('QQ likes only clear prior state after a confirmed zero count', async () => {
  for (const [metadata, confirmed] of [
    [{ total_song_num: 0 }, true],
    [{ songnum: '0' }, true],
    [{ dirinfo: { songCount: 0 } }, true],
    [{}, false],
    [{ hasmore: 0 }, false],
    ...[false, true, null, '', -1, 1.5, {}, 2 ** 53].flatMap((value) => [
      [{ total_song_num: value }, false],
      [{ dirinfo: { songCount: value } }, false],
    ]),
  ]) {
    const q = harness()
    const { sdk, offsets } = likesSdk(q, () => ({ songlist: [], ...metadata }))
    const local = playlistStore(q, { getFavSongs: (...args) => sdk.getFavSongs(...args) })
    local.state.tx_liked_song_ids.add('previous')
    const attempt = local.refreshPlatformFavoriteSongs(local.capturePlaylistAccount('tx'))
    if (confirmed) {
      await attempt
      assert.equal(local.state.tx_liked_song_ids.size, 0)
    } else {
      await assert.rejects(attempt, /获取喜欢歌曲失败/)
      assert.deepEqual(Array.from(local.state.tx_liked_song_ids), ['previous'])
    }
    assert.deepEqual(offsets, [0])
  }
})

test('QQ likes infer an extra page only when a full page has no conclusive count or pagination flag', async () => {
  for (const [firstMetadata, nextMetadata, nextSize, expectedOffsets, finalCount] of [
    [{}, {}, 15, [0, 100], 115],
    [{ total_song_num: false }, {}, 15, [0, 100], 115],
    [{}, {}, 0, [0, 100], 100],
    [{ total_song_num: 100 }, {}, 15, [0], 100],
    [{ hasmore: 0 }, {}, 15, [0], 100],
    [{ total_song_num: 200 }, {}, 100, [0, 100], 200],
  ]) {
    const q = harness()
    const { sdk, offsets } = likesSdk(q, (begin) => {
      if (begin === 0) return { songlist: qqSongs(1, 100), ...firstMetadata }
      assert.equal(begin, 100)
      return { songlist: qqSongs(101, nextSize), ...nextMetadata }
    })
    const local = playlistStore(q, { getFavSongs: (...args) => sdk.getFavSongs(...args) })
    await local.refreshPlatformFavoriteSongs(local.capturePlaylistAccount('tx'))
    assert.deepEqual(offsets, expectedOffsets)
    assert.equal(local.state.tx_liked_song_ids.size, finalCount)
  }
})

test('QQ likes reject an empty next page promised by a pagination flag, even without a total', async () => {
  const q = harness()
  const { sdk, offsets } = likesSdk(q, (begin) => begin === 0
    ? { songlist: qqSongs(1, 100), hasmore: '1' }
    : { songlist: [], hasmore: 0 })
  const local = playlistStore(q, { getFavSongs: (...args) => sdk.getFavSongs(...args) })
  local.state.tx_liked_song_ids.add('previous')
  await assert.rejects(local.refreshPlatformFavoriteSongs(local.capturePlaylistAccount('tx')), /获取喜欢歌曲失败/)
  assert.deepEqual(Array.from(local.state.tx_liked_song_ids), ['previous'])
  assert.deepEqual(offsets, [0, 100])
})

test('a partial QQ/KG likes write preserves confirmed changes and runs no auto likes reload', async () => {
  const q = harness()
  let qqReads = 0
  let kgReads = 0
  const local = playlistStore(q, {
    getFavSongs: async () => { qqReads++; return { list: [], total: 0 } },
  }, [], {
    settings: { 'common.kg_cookie': 'userid=7; token=test' },
    kg: { getUserPlaylists: async () => { kgReads++; return { success: true, data: { createdList: [], collectedList: [] } } } },
  })
  const qq = local.capturePlaylistAccount('tx')
  const kg = local.capturePlaylistAccount('kg')
  assert.equal(local.commitPlatformTracksWrite(qq, true, undefined, {
    likes: { ids: ['42'], liked: true },
  }), true)
  assert.equal(local.commitPlatformTracksWrite(kg, true, undefined, {
    likesStateIncomplete: true,
  }), true)
  await tick()
  assert.equal(qqReads, 0)
  assert.equal(kgReads, 0)
  assert.ok(local.state.tx_liked_song_ids.has('42'))
  assert.equal(local.state.kg_liked_song_ids.size, 0)
  const multi = readFileSync(new URL('../../src/components/MusicMultiAddModal/MusicMultiAddModal.tsx', import.meta.url), 'utf8')
  assert.match(multi, /export\s*\{\s*default,[\s\S]*?from ['"]\.\.\/MusicAddModal\/MusicAddModal['"]/)
  const modal = readFileSync(new URL('../../src/components/MusicAddModal/MusicAddModal.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(modal, /refreshPlatformFavoriteSongs/)
  assert.doesNotMatch(modal, /notifyPlaylistDetailChanged/)
  assert.match(modal, /publishPlaylistTrackChanges\(\{ source: 'tx', listId: toListId, likes, added \}\)/)
  assert.match(modal, /if \(confirmed\) \{\s*publishPlaylistTrackChanges\(\{\s*source: 'kg'/)
})

test('KG batch API distinguishes all, partial, explicit zero, and unknown confirmations', async () => {
  let info
  const { addSongsToPlaylist } = load('src/utils/musicSdk/kg/utils/api.ts', {
    '@/utils/request': {},
    axios: async () => ({ data: { status: 1, data: { info } } }),
    'react-native-quick-md5': { stringMd5: () => 'fake-hash' },
    '@craftzdog/react-native-buffer': { Buffer },
    './crypto': {},
    './shared': { generateDeviceId: () => 'test-device', generateMid: () => 'test-mid' },
    '@/utils/common': {},
    '@/utils/hooks/useCookieGuard': {},
    '@/utils/accountInfo': {},
  })
  const songs = [{ name: 'One', hash: 'fake-a' }, { name: 'Two', hash: 'fake-b' }]
  for (const [rows, expected] of [[[{}, {}], 2], [[{}], 1], [[], 0], [undefined, null]]) {
    info = rows
    const result = await addSongsToPlaylist('userid=7; token=test', 10, songs)
    assert.equal(result.success, true)
    assert.equal(result.addedCount, expected)
  }
})

test('KG uncertain batch readiness blocks stale heart writes until an explicit interaction reloads likes', async () => {
  for (const addedCount of [1, null, 0]) {
    const writes = []
    let remote = [{ hash: 'old-song', fileId: 1 }]
    let reads = 0
    const kg = {
      getUserPlaylists: async () => ({
        success: true,
        data: { createdList: [{ id: '7', listid: 7, isFavorites: true }], collectedList: [] },
      }),
      getPlaylistSongs: async () => {
        reads++
        return { success: true, data: { list: remote } }
      },
      addSongToPlaylist: async () => {
        writes.push('add')
        return { success: true }
      },
      removeSongsFromPlaylist: async (_, __, fileIds) => {
        writes.push(...fileIds)
        return { success: true }
      },
    }
    const f = await likeActionHarness(kg)
    const account = f.capturePlaylistAccount('kg')
    await f.refreshPlatformLibrary('kg')
    assert.equal(f.arePlatformLikesReady(account), true)
    assert.deepEqual(Array.from(f.state.kg_liked_song_ids), ['old-song'])
    assert.equal(reads, 1)
    if (addedCount !== 0) remote = [...remote, { hash: 'new-song', fileId: 2 }]
    assert.equal(f.commitPlatformTracksWrite(account, true, undefined, {
      likesStateIncomplete: addedCount !== 0,
    }), true)
    await tick()
    assert.equal(reads, 1)
    assert.deepEqual(Array.from(f.state.kg_liked_song_ids), ['old-song'])
    if (addedCount === 0) {
      assert.equal(f.arePlatformLikesReady(account), true)
      continue
    }
    assert.equal(f.arePlatformLikesReady(account), false)
    const song = { source: 'kg', meta: { hash: 'new-song', songId: 'new-song' } }
    await f.actions.handleKgLikeMusic(song)
    await tick()
    assert.equal(reads, 2)
    assert.equal(f.arePlatformLikesReady(account), true)
    assert.deepEqual(writes, [2])
    assert.equal(reads, 2)
    assert.equal(f.state.kg_liked_song_ids.has('new-song'), false)
  }
})


test('heart on the active account’s own liked playlist unlikes directly before liked IDs are loaded', async () => {
  const f = await likeActionHarness()
  const account = f.capturePlaylistAccount('wy')
  await f.refreshPlatformPlaylists('wy', account)
  f.state.wy_uid = '17'
  f.state.wy_subscribed_playlists = [{ id: 99, userId: 17, name: '喜欢的音乐', specialType: 5 }]
  const action = f.actions.handleLikeMusic({ source: 'wy', id: 'wy_42', meta: { songId: 42 } }, 'wy__99')
  assert.equal(f.reads(), 0)
  assert.deepEqual(f.seen, [[42, false]])
  f.write.resolve(wyOk)
  assert.equal(await action, true)
  assert.deepEqual(f.toasts, [])
})

test('failed likes preload or a switched account never writes the queued heart action', async () => {
  for (const switched of [false, true]) {
    const f = await likeActionHarness()
    const action = f.actions.handleLikeMusic({ source: 'wy', id: 'wy_42', meta: { songId: 42 } })
    await tick()
    if (switched) {
      f.settings['common.wy_cookie'] = 'MUSIC_U=account-b'
      f.capturePlaylistAccount('wy')
      f.first.resolve([42])
    } else f.first.reject(new Error('likes unavailable'))
    await action
    assert.deepEqual(f.seen, [])
    assert.equal(f.toasts.length, switched ? 0 : 1)
  }
})

test('QQ own favorites force the initial filled display; a cold read cannot reverse the displayed intent', async () => {
  for (const listId of ['tx__99', 'tx__100', 'search', undefined]) {
    let reads = 0
    const writes = []
    const pending = pause()
    const f = await likeActionHarness(undefined, {
      getUserPlaylists: async () => [{ id: '99', tid: 99, dirid: 201, isCollected: false }],
      getFavSongs: () => {
        reads++
        return pending.promise
      },
      likeSong: async (id, like) => { writes.push([id, like]); return true },
    })
    const account = f.capturePlaylistAccount('tx')
    await f.refreshPlatformPlaylists('tx', account, true)
    const song = { source: 'tx', id: 'tx_42', meta: { songId: '42' } }
    const inOwnFavorites = listId === 'tx__99'
    const action = f.actions.handleTxLikeMusic(song, listId)
    assert.equal(f.heart.getQQHeartDisplay(song, inOwnFavorites), !inOwnFavorites)
    await f.advance(500)
    if (listId === 'tx__99') assert.equal(reads, 0)
    else {
      await tick()
      assert.equal(reads, 1)
      assert.deepEqual(writes, [])
      pending.resolve({ list: [{ mid: '42' }], hasMore: false })
    }
    assert.equal(await action, inOwnFavorites ? true : undefined)
    assert.deepEqual(writes, inOwnFavorites ? [['42', false]] : [])
    assert.equal(f.state.tx_liked_song_ids.has('42'), !inOwnFavorites)
    assert.deepEqual(f.toasts, [])
  }
})

test('QQ heart shows the intent immediately and 50 taps at 200 ms never write an unchanged state', async () => {
  const writes = []
  const f = await likeActionHarness(undefined, {
    getFavSongs: async () => ({ list: [], total: 0, hasMore: false }),
    likeSong: async (...args) => { writes.push(args); return true },
  })
  await f.refreshPlatformFavoriteSongs(f.capturePlaylistAccount('tx'))
  const song = { source: 'tx', id: 'tx_Heart42', meta: { id: '42', songId: 'Heart42' } }
  let result
  for (let i = 0; i < 50; i++) {
    result = f.actions.handleTxLikeMusic(song)
    assert.equal(f.heart.getQQHeartDisplay(song), i % 2 === 0)
    assert.equal(f.state.tx_liked_song_ids.has('42'), false)
    if (i < 49) await f.advance(200)
  }
  await f.advance(500)
  await result
  assert.deepEqual(writes, [])
  const click = f.actions.handleTxLikeMusic(song)
  await f.advance(499)
  assert.deepEqual(writes, [])
  await f.advance(1)
  await click
  assert.deepEqual(writes, [['42', true]])
  assert.equal(f.state.tx_liked_song_ids.has('42'), true)
  assert.deepEqual(f.changes, [])
  assert.deepEqual(f.tracksCommitted, [['tx', f.capturePlaylistAccount('tx').version]])
})

test('QQ heart keeps the last intent while a write is in flight and waits before reversing it', async () => {
  const writes = []
  const first = pause()
  const f = await likeActionHarness(undefined, {
    getFavSongs: async () => ({ list: [], total: 0, hasMore: false }),
    likeSong: async (...args) => {
      writes.push(args)
      if (writes.length === 1) await first.promise
      return true
    },
  })
  await f.refreshPlatformFavoriteSongs(f.capturePlaylistAccount('tx'))
  const song = { source: 'tx', id: 'tx_Heart43', meta: { id: '43', songId: 'Heart43' } }
  const add = f.actions.handleTxLikeMusic(song)
  await f.advance(500)
  assert.deepEqual(writes, [['43', true]])
  const remove = f.actions.handleTxLikeMusic(song)
  assert.equal(f.heart.getQQHeartDisplay(song), false)
  await f.advance(500)
  assert.deepEqual(writes, [['43', true]])
  first.resolve()
  await add
  await f.advance(499)
  assert.deepEqual(writes, [['43', true]])
  await f.advance(1)
  await remove
  assert.deepEqual(writes, [['43', true], ['43', false]])
  assert.equal(f.heart.getQQHeartDisplay(song), false)
})

test('QQ heart rolls the display back on write failure without retrying', async () => {
  const writes = []
  const f = await likeActionHarness(undefined, {
    getFavSongs: async () => ({ list: [], total: 0, hasMore: false }),
    likeSong: async (...args) => { writes.push(args); throw new Error('write failed') },
  })
  const song = { source: 'tx', id: 'tx_Heart44', meta: { id: '44', songId: 'Heart44' } }
  const write = f.actions.handleTxLikeMusic(song)
  assert.equal(f.heart.getQQHeartDisplay(song), true)
  await f.advance(500)
  await write
  await f.advance(1500)
  assert.deepEqual(writes, [['44', true]])
  assert.equal(f.heart.getQQHeartDisplay(song), false)
  assert.deepEqual(f.toasts, ['op_failed_with_message'])
  assert.deepEqual(f.tracksCommitted, [])
})

test('QQ pending heart does not leak into a new account even for the same song', async () => {
  const writes = []
  const f = await likeActionHarness(undefined, {
    getFavSongs: async () => ({ list: [], total: 0, hasMore: false }),
    likeSong: async (...args) => { writes.push(args); return true },
  })
  const song = { source: 'tx', meta: { id: '45', songId: 'Heart45' } }
  const old = f.actions.handleTxLikeMusic(song)
  assert.equal(f.heart.getQQHeartDisplay(song), true)
  const cookie = payload('54321')
  f.settings['common.tx_cookie'] = cookie
  f.switchQQ(cookie)
  assert.equal(f.heart.getQQHeartDisplay(song), false)
  await f.advance(500)
  await old
  assert.deepEqual(writes, [])
})

test('a normal NetEase playlist with a favorites-looking name still waits and toggles the heart', async () => {
  const f = await likeActionHarness()
  await f.refreshPlatformPlaylists('wy')
  f.state.wy_uid = '17'
  f.state.wy_subscribed_playlists = [{ id: 99, userId: 17, name: '周末喜欢的音乐', specialType: 0 }]
  const action = f.actions.handleLikeMusic({ source: 'wy', id: 'wy_42', meta: { songId: 42 } }, 'wy__99')
  await tick()
  assert.equal(f.reads(), 1)
  assert.deepEqual(f.seen, [])
  f.first.resolve([])
  await tick()
  assert.deepEqual(f.seen, [[42, true]])
  f.write.resolve(wyOk)
  await action
  assert.deepEqual(f.toasts, [])
})

test('KuGou explicit unlike only looks up a missing fileId, following a full page with no reliable total', async () => {
  const offsets = []
  const writes = []
  const f = await likeActionHarness({
    getUserPlaylists: async () => ({
      success: true, data: { createdList: [{ id: 'c', listid: 7, isFavorites: true }], collectedList: [] },
    }),
    getPlaylistSongs: async (_, id, page) => {
      assert.equal(id, 'c')
      offsets.push(page)
      const list = page === 1
        ? Array.from({ length: 500 }, (_, i) => ({ hash: 'other-' + i, fileId: i + 10 }))
        : [{ hash: 'liked-song', fileId: 810 }]
      return { success: true, data: { list, total: list.length } }
    },
    removeSongsFromPlaylist: async (_, listId, fileIds) => {
      assert.equal(listId, 7)
      writes.push(...fileIds)
      return { success: true }
    },
  })
  await f.refreshPlatformPlaylists('kg')
  const account = f.capturePlaylistAccount('kg')
  const song = { id: 'kg_liked-song', source: 'kg', meta: { songId: 'liked-song', hash: 'liked-song' } }
  assert.equal(f.arePlatformLikesReady(account), false)
  assert.equal(await f.actions.handleKgLikeMusic(song, 'kg__c'), true)
  assert.equal(f.arePlatformLikesReady(account), false)
  assert.deepEqual(offsets, [1, 2])
  assert.deepEqual(writes, [810])
  assert.deepEqual(f.toasts, [])
})

test('each platform shares first likes load and merges latest acknowledged writes without unread retry', async () => {
  for (const source of ['wy', 'tx', 'kg']) {
    const original = pause()
    let reads = 0
    const getData = () => {
      reads++
      return original.promise
    }
    const local = playlistStore(harness(), {
      getFavSongs: async () => ({ list: (await getData()).map((id) => ({ mid: id })) }),
    }, [], {
      settings: { 'common.wy_cookie': 'MUSIC_U=fake', 'common.kg_cookie': 'userid=7; token=fake' },
      wy: { getLikedSongList: getData },
      kg: {
        getUserPlaylists: async () => ({
          success: true,
          data: { createdList: [{ id: '7', listid: 7, isFavorites: true }], collectedList: [] },
        }),
        getPlaylistSongs: async () => ({
          success: true, data: { list: (await getData()).map((hash) => ({ hash, fileId: 11 })) },
        }),
      },
    })
    const account = local.capturePlaylistAccount(source)
    if (source === 'kg') await local.ensurePlatformPlaylists('kg', false, account)
    const old = local.refreshPlatformFavoriteSongs(account)
    const waiter = local.ensurePlatformLikes(account)
    await tick()
    assert.equal(reads, 1, source)
    assert.equal(local.commitPlatformLikeWrite(account, ['42'], true), true)
    assert.equal(local.commitPlatformTracksWrite(account, true, undefined, {
      likes: { ids: ['42', '43'], liked: false },
    }), true)
    assert.equal(local.commitPlatformLikeWrite(account, ['44'], true), true)
    const joined = local.refreshPlatformFavoriteSongs(account)
    assert.equal(joined, old)
    const likes = () => local.state[source + '_liked_song_ids']
    assert.deepEqual(Array.from(likes()), ['44'])
    original.resolve(['42', '43', '45'])
    await Promise.all([old, joined, waiter])
    assert.equal(reads, 1)
    assert.equal(local.arePlatformLikesReady(account), true)
    assert.deepEqual(Array.from(likes()), ['45', '44'])
  }
})

test('first QQ likes delta survives failed load retry but cannot leak after A→B→A', async () => {
  const q = harness()
  let read = pause()
  const local = playlistStore(q, { getFavSongs: () => read.promise })
  const original = local.capturePlaylistAccount('tx')
  const failure = local.refreshPlatformFavoriteSongs(original)
  const rejected = assert.rejects(failure, /offline/)
  assert.equal(local.commitPlatformLikeWrite(original, ['44'], true), true)
  read.reject(new Error('offline'))
  await rejected
  assert.equal(local.arePlatformLikesReady(original), false)

  read = pause()
  const retry = local.refreshPlatformFavoriteSongs(original)
  read.resolve({ list: [{ mid: '45' }] })
  await retry
  assert.deepEqual(Array.from(local.state.tx_liked_song_ids), ['45', '44'])

  q.replace(payload('23456'))
  read = pause()
  for (const listener of local.config) listener(['common.tx_cookie'])
  const beta = local.capturePlaylistAccount('tx')
  await tick()
  assert.equal(local.commitPlatformLikeWrite(beta, ['66'], true), true)
  const betaRead = read
  q.replace(payload('12345'))
  read = pause()
  for (const listener of local.config) listener(['common.tx_cookie'])
  const alpha = local.capturePlaylistAccount('tx')
  await tick()
  assert.equal(local.commitPlatformLikeWrite(beta, ['67'], true), false)
  const fresh = local.refreshPlatformFavoriteSongs(alpha)
  betaRead.resolve({ list: [{ mid: '68' }] })
  read.resolve({ list: [{ mid: '69' }] })
  await fresh
  assert.deepEqual(Array.from(local.state.tx_liked_song_ids), ['69'])
})

test('a count-only change invalidates the page cache without inventing local tracks', async () => {
  const notices = []
  const { publishPlaylistTrackChanges, recordPlaylistTrackChanges } = trackChangesFixture(
    change => notices.push(change), (_source, _id) => { notices.push('invalidated') }
  )
  publishPlaylistTrackChanges({ source: 'kg', listId: '12', unconfirmed: true, addedCount: 8 })
  assert.equal(notices[0], 'invalidated')
  assert.deepEqual(notices.at(-1), { source: 'kg', listId: '12', unconfirmed: true, addedCount: 8 })
  assert.equal(recordPlaylistTrackChanges(notices.at(-1)).size, 0)
})

test('a write invalidates an in-flight first page as well as cached later pages', async () => {
  const deferred = pause()
  const f = detailFixture(() => deferred.promise)
  const request = f.getListDetail('12', 'tx', 1)
  const stale = assert.rejects(request, /发生修改/)
  f.markPlaylistDetailStale('tx', '12')
  deferred.resolve(detailResult(['old']))
  await stale
})

test('an ordinary WY playlist with the favorite title cannot send confirmed writes to the favorites list', async () => {
  const local = playlistStore(harness(), {}, [], {
    settings: { 'common.wy_cookie': 'MUSIC_U=fake' },
    wy: { getUserPlaylists: async () => [
      { id: '17', userId: 17, specialType: 5, name: '我喜欢的音乐' },
      { id: '18', userId: 17, specialType: 0, name: '我喜欢的音乐' },
      { id: '19', userId: 19, specialType: 5, name: '我喜欢的音乐', subscribed: true },
    ] },
  })
  const account = local.capturePlaylistAccount('wy')
  assert.equal(local.isOwnFavoriteList(account, 'wy__17'), false)
  await local.ensurePlatformPlaylists('wy')
  assert.equal(local.isOwnFavoriteList(account, 'wy__17'), true)
  assert.equal(local.isOwnFavoriteList(account, 'wy__18'), false)
  assert.equal(local.isOwnFavoriteList(account, 'wy__19'), false)
  const multi = readFileSync(new URL('../../src/components/MusicMultiAddModal/MusicMultiAddModal.tsx', import.meta.url), 'utf8')
  assert.match(multi, /export\s*\{\s*default,[\s\S]*?from ['"]\.\.\/MusicAddModal\/MusicAddModal['"]/)
  for (const path of [
    'MusicAddModal/MusicAddModal.tsx', 'OnlineList/index.tsx',
  ]) {
    const text = readFileSync(new URL('../../src/components/' + path, import.meta.url), 'utf8')
    assert.match(text, /isOwnFavoriteList\(account,/)
    assert.doesNotMatch(text, /endsWith\('喜欢的音乐'\)|notifyPlaylistDetailChanged/)
  }
})

test('NetEase first likes read does not restore a removed numeric song ID', async () => {
  const f = await likeActionHarness()
  const account = f.capturePlaylistAccount('wy')
  const initial = f.refreshPlatformFavoriteSongs(account)
  await tick()
  assert.equal(f.reads(), 1)
  assert.equal(f.commitPlatformLikeWrite(account, [42], false), true)
  f.first.resolve([42, 43])
  await initial
  assert.deepEqual(Array.from(f.state.wy_liked_song_ids), ['43'])
  assert.equal(f.arePlatformLikesReady(account), true)
  assert.equal(f.reads(), 1)
})
