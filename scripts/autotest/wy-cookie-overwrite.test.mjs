import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const load = (path, mocks = {}, globals = {}) => {
  const source = readFileSync(new URL('../../src/' + path, import.meta.url), 'utf8')
  const code = ts.transpile(source, {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  })
  const exports = {}
  runInNewContext(code, {
    exports,
    require(id) {
      assert.ok(Object.hasOwn(mocks, id), 'Missing mock: ' + id)
      return mocks[id]
    },
    ...globals,
  })
  return exports
}

const cookieTools = load('utils/cookie.ts')
const { normalizeWyCookie, sanitizeCookie } = cookieTools
const oldCookie = 'MUSIC_U=A; __csrf=1; os=android; MUSIC_U=B; __csrf=2; MUSIC_U=C; __csrf=3; deviceId=x=y'
const newestCookie = 'MUSIC_U=C; __csrf=3; os=android; deviceId=x=y'

test('NetEase migration keeps the last nonempty legacy credentials and other fields', () => {
  assert.equal(normalizeWyCookie(oldCookie), newestCookie)
  assert.equal(normalizeWyCookie(newestCookie), newestCookie)
  assert.equal(normalizeWyCookie('Cookie: MUSIC_U=A；__csrf=1\nMUSIC_U=B; __csrf=; _csrf=legacy'),
    'MUSIC_U=B; __csrf=1; _csrf=legacy')
  assert.equal(normalizeWyCookie('MUSIC_U=A; MUSIC_U=' + 'X'.repeat(8193)), 'MUSIC_U=A')
  assert.equal(normalizeWyCookie('MUSIC_U=A; unrelated=1; unrelated=2'),
    'MUSIC_U=A; unrelated=1; unrelated=2')
  assert.equal(sanitizeCookie(oldCookie), 'MUSIC_U=A; __csrf=1; os=android; deviceId=x=y')
})

const settingsHarness = (initial) => {
  const defaults = {
    version: '2.15',
    'common.wy_cookie': '',
    'common.kg_cookie': '',
    'common.navOrder': [],
    'common.showExitBtn': true,
    'common.homeFeedSource': 'wy',
    'common.myPageSource': 'local',
  }
  const saved = []
  const state = { setting: { ...defaults } }
  const config = load('config/setting.ts', {
    '@/config/constant': {
      SIDEBAR_NAV_IDS: [],
      storageDataPrefix: { setting: 'settings', hotSearchRotation: 'hot' },
      storageDataPrefixOld: {},
    },
    '@/config/defaultSetting': defaults,
    '@/plugins/storage': {
      getData: async () => initial,
      removeData: async () => {},
      saveData: async (key, value) => saved.push([key, value]),
    },
    '@/core/bgTune': { cloneOriginalTune: () => ({}), normalizeBgTune: (value) => value },
    './migrateSetting': {},
    '@/store/setting/state': state,
    './migrate': {},
    '@/utils/tools': {},
    '@/utils': { compareVer: () => 0 },
    '@/utils/cookie': cookieTools,
  })
  const update = (setting) => {
    const result = config.updateSetting(setting)
    state.setting = result.setting
    return result
  }
  return { config, update, saved, state }
}

test('hydration and subsequent settings/restore updates normalize before other consumers read', async () => {
  const f = settingsHarness({ 'common.wy_cookie': oldCookie })
  const { setting } = await f.config.initSetting()
  assert.equal(setting['common.wy_cookie'], newestCookie)
  assert.equal(f.saved[0][1]['common.wy_cookie'], newestCookie)
  const write = f.update({
    ...setting,
    'common.wy_cookie': oldCookie,
    'common.kg_cookie': 'token=one; token=two',
  })
  assert.equal(write.updatedSetting['common.wy_cookie'], newestCookie)
  assert.equal(write.setting['common.kg_cookie'], 'token=one; token=two')
  assert.equal(f.update({ 'common.wy_cookie': oldCookie }).updatedSettingKeys.includes('common.wy_cookie'), false)
})

const renewalHarness = () => {
  const f = settingsHarness({})
  f.update({ 'common.wy_cookie': oldCookie })
  const requests = []
  const writes = []
  const timers = []
  const session = load('core/platformPlaylistSession.ts', {
    '@/store/setting/state': f.state,
    '@/utils/musicSdk/tx/qqSessionAccess': {},
  })
  const user = load('utils/musicSdk/wy/user.js', {
    '@/core/platformPlaylistSession': session,
    '@/utils/cookie': cookieTools,
    '../../request': {},
    './utils/crypto': {
      weapi: ({ csrf_token }) => ({ params: csrf_token, encSecKey: '' }),
    },
    './utils': { readCookieField: (value, key) => new RegExp('(?:^|;\\s*)' + key + '=([^;]*)').exec(value)?.[1] ?? '' },
    '@/utils/data': {},
    '@/utils/tools': {},
    '@/utils/log': { log: { error() {} } },
    '@/utils/wyRenewal': {
      requestWyRenewal: (cookie, body) => new Promise((resolve) => requests.push({ cookie, body, resolve })),
    },
    '@/store/setting/state': f.state,
    '@/store/user/action': {},
    '@/utils/accountInfo': {},
  }, {
    global: {
      app_event: {
        emit(name, cookie) {
          assert.equal(name, 'wy-cookie-set')
          f.update({ 'common.wy_cookie': cookie })
          writes.push(cookie)
          // Existing config listeners may capture the session synchronously on a write.
          session.capturePlaylistAccount('wy')
        },
      },
    },
    setTimeout() {},
    clearTimeout() {},
    setInterval: (fn, ms) => {
      timers.push({ fn, ms })
      return timers.length
    },
  }).default
  return { ...f, user, session, requests, writes, timers }
}

test('two renewals replace instead of appending, preserve unrelated fields and retain a missing CSRF', async () => {
  const f = renewalHarness()
  const account = f.session.capturePlaylistAccount('wy')
  const a = f.user.refreshLoginToken(account.cookie, true)
  await Promise.resolve()
  assert.equal(f.requests[0].cookie, newestCookie)
  assert.equal(f.requests[0].body, 'params=3&encSecKey=')
  f.requests[0].resolve({ code: 200, musicU: 'D', csrf: '4' })
  assert.equal((await a).success, true)

  const updated = 'MUSIC_U=D; __csrf=4; os=android; deviceId=x=y'
  assert.equal(f.writes[0], updated)
  assert.equal(f.session.isCurrentPlaylistAccount(account), true)
  assert.equal(f.timers[0].ms, 60 * 60 * 1000)

  const b = f.user.refreshLoginToken(updated, true)
  await Promise.resolve()
  assert.equal(f.requests[1].cookie, updated)
  f.requests[1].resolve({ code: 200, musicU: 'E', csrf: '' })
  assert.equal((await b).success, true)
  assert.equal(f.writes[1], 'MUSIC_U=E; __csrf=4; os=android; deviceId=x=y')
  assert.equal(f.session.isCurrentPlaylistAccount(account), true)
})

test('a late renewal cannot overwrite a newer account', async () => {
  const f = renewalHarness()
  const request = f.user.refreshLoginToken(newestCookie, true)
  await Promise.resolve()
  f.update({ 'common.wy_cookie': 'MUSIC_U=other; __csrf=other' })
  f.requests[0].resolve({ code: 200, musicU: 'stale', csrf: 'stale' })
  assert.equal((await request).reason, 'stale')
  assert.equal(f.state.setting['common.wy_cookie'], 'MUSIC_U=other; __csrf=other')
  assert.deepEqual(f.writes, [])
})

test('an invalid returned token does not overwrite the saved credentials', async () => {
  const f = renewalHarness()
  const request = f.user.refreshLoginToken(newestCookie, true)
  await Promise.resolve()
  f.requests[0].resolve({ code: 200, musicU: 'broken; other=field', csrf: 'unused' })
  assert.equal((await request).reason, 'invalid renewed cookie')
  assert.equal(f.state.setting['common.wy_cookie'], newestCookie)
  assert.deepEqual(f.writes, [])
})

