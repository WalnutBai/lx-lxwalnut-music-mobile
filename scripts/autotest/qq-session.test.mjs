import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const {
  mergeQQCookie,
  normalizeQQCookie,
  parseQQCookieCredential,
  QQAuthenticationError,
  QQ_RENEW_AGE,
  QQ_RETRY_BACKOFF,
  qqRenewalDue,
} = require('../../.tmp/autotest/src/utils/musicSdk/tx/qqCookie.js')
const { createQQSession } = require('../../.tmp/autotest/src/utils/musicSdk/tx/qqSession.js')

const NOW = 1700000000000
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

const harness = ({ original = payload(), verify = async () => ({ name: 'test' }), renew } = {}) => {
  let saved = original
  let time = NOW
  const writes = []
  const statuses = []
  const calls = []
  const session = createQQSession({
    now: () => time,
    getCookie: () => saved,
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
  }
}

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

test('fresh credential checks, expiry metadata and 24h fallback', async () => {
  const fresh = payload('12345', 'fake-old', NOW)
  const q = harness({ original: fresh })
  await q.run('startup')
  await q.run('foreground')
  await q.run('hourly')
  assert.equal(q.calls.length, 0)
  assert.equal(qqRenewalDue(fresh + '; psrf_access_token_expiresAt=1', NOW), false)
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
      await Promise.resolve()
      assert.equal(q.calls.length, 1)
      for (const cookie of replacements) q.replace(cookie)
      if (outcome === 'success')
        renew.resolve({ result: 'ok', cookie: payload('12345', 'fake-new') })
      else renew.reject(new Error('fake network secret not for logs'))
      assert.equal((await attempt).reason, 'stale')
      assert.equal(q.writes.length, 0)
      assert.deepEqual(
        q.statuses.map(([, status]) => status),
        ['checking']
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

const businessAccess = (q) => {
  const value = load('src/utils/musicSdk/tx/qqSessionAccess.ts', {
    '@/store/setting/state': { setting: { 'common.tx_cookie': q.get() } },
    './qqCookie': txCookieModule,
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
  let keyExpiresIn
  let bodySent = ''
  const logs = []
  const { requestQQCredentialRenewal } = load('src/utils/musicSdk/tx/login.ts', {
    'node-forge': {},
    './utils/crypto': {},
    '@/utils/request': {},
    '@/utils/log': { log: {}, devLog: (value) => logs.push(value) },
    './qqCookie': txCookieModule,
    './qqAuthRequest': {
      postQQAuth: async (_cookie, wire) => {
        bodySent = wire
        return {
          statusCode: 200,
          body: {
            code: responseCode,
            req_0: {
              code: 0,
              data: {
                musickey: 'fake-new',
                musickeyCreateTime: NOW / 1000,
                keyExpiresIn,
                refresh_token: 'fake-new-refresh==&x=1',
              },
            },
          },
        }
      },
    },
  })
  const id = '90071992547409931234'
  const original = payload(id) + '; tmeLoginType=7; misc=x=y&z=1; psrf_musickey_expiresAt=1700002000'
  const result = await requestQQCredentialRenewal(original)
  const { comm, req_0: request } = JSON.parse(bodySent)
  assert.match(bodySent, new RegExp(`"uin":${id},`))
  assert.match(bodySent, new RegExp(`"musicid":${id},`))
  assert.deepEqual(comm, { uin: Number(id), format: 'json', ct: 24, cv: 0, authst: 'fake-old', tmeLoginType: 7 })
  assert.equal(request.param.str_musicid, id)
  assert.equal(result.result, 'ok')
  const merged = parseQQCookieCredential(result.cookie)
  assert.equal(merged.musickey, 'fake-new')
  assert.equal(merged.get('qm_keyst'), 'fake-new')
  assert.equal(merged.get('psrf_qqrefresh_token'), 'fake-new-refresh==&x=1')
  assert.equal(merged.get('psrf_qqaccess_token'), 'fake-access')
  assert.equal(merged.get('misc'), 'x=y&z=1')
  assert.equal(merged.get('psrf_musickey_expiresAt'), '')
  assert.equal((await requestQQCredentialRenewal(payload(id))).result, 'ok')
  assert.equal(JSON.parse(bodySent).comm.tmeLoginType, 2)
  keyExpiresIn = 259200
  const timed = await requestQQCredentialRenewal(original)
  assert.equal(timed.result, 'ok')
  assert.equal(parseQQCookieCredential(timed.cookie).get('psrf_musickey_expiresAt'), String(NOW / 1000 + 259200))
  assert.ok(!logs.join('\n').includes('fake-new'))
  responseCode = 1000
  assert.equal((await requestQQCredentialRenewal(original)).result, 'rejected')
})

test('web auth transport rejects redirects and does not log server or network secret', async () => {
  let requested
  let statusCode = 302
  const { postQQAuth } = load('src/utils/musicSdk/tx/qqAuthRequest.ts', {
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
  const cookie = payload('90071992547409931234')
  let body = { code: 0 }
  let wire
  const { default: user } = load('src/utils/musicSdk/tx/user.ts', {
    '../../request': {},
    './utils/crypto': {},
    '@/utils/log': {},
    '@/utils/accountInfo': {
      extractAccountInfo: (profile) => ({ name: profile.nick, avatar: '' }),
    },
    './login': { parseQQCookieCredential },
    './qqCookie': txCookieModule,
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
  body.req_0.data.info.uin = '12'
  await assert.rejects(user.getUserInfo(cookie), QQAuthenticationError)
})

test('simultaneous foreground no-op never skips startup validation; early failed renewal is retried', async () => {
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
  assert.equal(checks, 1)
  assert.equal(q.calls.length, 1)
  q.advance(QQ_RETRY_BACKOFF)
  await q.run('foreground')
  assert.equal(q.calls.length, 2)
})
