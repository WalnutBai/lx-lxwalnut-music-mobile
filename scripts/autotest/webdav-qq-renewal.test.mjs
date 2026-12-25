import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const load = (path, dependencies) => {
  const source = readFileSync(new URL('../../src/' + path, import.meta.url), 'utf8')
  const { outputText, diagnostics } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    reportDiagnostics: true,
  })
  assert.deepEqual(diagnostics, [])
  const exports = {}
  new Function('require', 'exports', outputText)(id => {
    assert.ok(Object.hasOwn(dependencies, id), id)
    return dependencies[id]
  }, exports)
  return exports
}

const cookieModule = load('utils/musicSdk/tx/qqCookie.ts', { 'node-forge': {} })
const { createQQSession } = load('utils/musicSdk/tx/qqSession.ts', { './qqCookie': cookieModule })
const now = 1700000000000
const day = 86400000
const cookie = (key, created = now - 2 * day, id = '123456', expiry) =>
  'uin=' + id + '; qqmusic_key=' + key +
  '; psrf_qqopenid=fixture-open; psrf_qqaccess_token=fixture-access; psrf_qqrefresh_token=fixture-refresh' +
  (created === undefined ? '' : '; psrf_musickey_createtime=' + created / 1000) +
  (expiry ? '; psrf_musickey_expiresat=' + expiry / 1000 : '')
const old = cookie('old')
const next = cookie('next', now)
const newer = cookie('newer', now - day / 2, '123456', now + 2 * day)
const profile = { verifiedForWebDAV: true, verifiedAccountId: '123456' }

const fixture = ({ initial = old, source = 'web', before, verify, renew } = {}) => {
  let raw = initial
  let time = now
  const state = { renewals: [], published: [], checks: [], status: [], before: [], writes: [] }
  const publish = (value, validProfile, current, fresh) => {
    assert.ok(current())
    state.published.push({ cookie: value, proof: validProfile, fresh: !!fresh })
  }
  const session = createQQSession({
    getCookie: () => raw,
    getLoginSource: () => source,
    writeCookie: (value, shared, observedRemote) => { raw = value; state.writes.push([value, shared]); state.observedRemote=observedRemote },
    verify: async (value, mode) => {
      state.checks.push([value, mode])
      return verify ? verify(value, mode) : profile
    },
    renew: async value => {
      state.renewals.push(value)
      return renew ? renew(value) : { result: 'ok', cookie: next }
    },
    beforeRenew: async (snapshot, current, commit, checked) => {
      state.before.push([snapshot.cookie, checked])
      const adopt = (value, sameAccount = true) => {
        assert.ok(current())
        commit(value, sameAccount, () => { raw = value })
        assert.ok(current())
      }
      return before ? before({ snapshot, current, adopt, checked, publish, state }) : { publish }
    },
    setStatus: (_snapshot, status, _profile, _previous, publication) => state.status.push([status, publication]),
    now: () => time,
  })
  return { session, state, getCookie: () => raw, replace: value => { raw = value }, advance: ms => { time += ms } }
}

test('QQ renewal response identity and normalized cookie use the same parse result', async () => {
  const raw = 'Cookie: ' + next + '; qqmusic_key=undefined'
  const parse = cookieModule.parseQQCookie
  const parsed = []
  cookieModule.parseQQCookie = value => { parsed.push(value); return parse(value) }
  try {
    const f = fixture({ renew: () => ({ result: 'ok', cookie: raw }) })
    assert.equal((await f.session.run('startup')).success, true)
    assert.deepEqual(f.state.writes, [[next, true]])
    assert.equal(parsed.filter(value => value === raw).length, 1)
    // The one additional parse observes the actual committed Cookie, not the renewal response identity.
    assert.equal(parsed.filter(value => value === next).length, 1)
  } finally { cookieModule.parseQQCookie = parse }
})

test('Q01 cloud candidate adopted before renewal; valid newer key skips QQ renewal with same lineage', async () => {
  const f = fixture({ before: async ({ adopt }) => { adopt(newer); return {
    adoptedProfile: profile, publish: () => assert.fail('must not republish cloud rotation'),
  } } })
  const account = f.session.observe().accountVersion
  const result = await f.session.run('startup')
  assert.equal(result.reason, 'cloud')
  assert.equal(f.getCookie(), newer)
  assert.equal(f.session.observe().accountVersion, account)
  assert.deepEqual(f.state.renewals, [])
  assert.equal(f.state.before.length, 1)
})

test('Q02 cloud candidate still due uses it once; never recursively preflights or revalidates adopted proof', async () => {
  const dueCandidate = cookie('candidate', now - 2 * day, '123456', now + day / 2)
  const f = fixture({ before: async ({ adopt, publish }) => {
    adopt(dueCandidate)
    return { adoptedProfile: profile, publish }
  } })
  const result = await f.session.run('startup')
  assert.equal(result.success, true)
  assert.deepEqual(f.state.renewals, [dueCandidate])
  assert.deepEqual(f.state.checks, [[next, 'renewed-key']])
  assert.equal(f.state.before.length, 1)
  assert.deepEqual(f.state.published.map(x => x.cookie), [next])
})

test('Q03 adopted key still due under original fallback window renews', async () => {
  const noExpiry = cookie('candidate', now - 5 * day)
  const f = fixture({ before: async ({ adopt, publish }) => { adopt(noExpiry); return { adoptedProfile: profile, publish } } })
  assert.equal((await f.session.run('startup')).success,true)
  assert.deepEqual(f.state.renewals,[noExpiry])
  const unchanged = fixture()
  await unchanged.session.run('startup')
  assert.deepEqual(unchanged.state.renewals, [old])
})

test('Q04 cloud unavailable permits local renewal; different-account replacement ends the old task', async () => {
  const missing = fixture({ before: async () => { throw Error('offline') } })
  await missing.session.run('startup')
  assert.deepEqual(missing.state.renewals, [old])
  const switched = fixture({ before: async ({ adopt, publish }) => {
    adopt(cookie('other', now, '987654'), false)
    return { adoptedProfile: { verifiedAccountId: '987654' }, publish }
  } })
  assert.equal((await switched.session.run('startup')).reason, 'stale')
  assert.deepEqual(switched.state.renewals, [])
  assert.equal(switched.state.published.length, 0)
})

test('Q05 provisional renewed key publishes only after later successful validation, fresh cloud context', async () => {
  let unavailable = true
  const f = fixture({ verify: async () => {
    if (unavailable) throw Error('timeout')
    return profile
  } })
  const result = await f.session.run('startup')
  assert.equal(result.success, true)
  assert.equal(f.getCookie(), next)
  assert.deepEqual(f.state.published, [])
  unavailable = false
  await f.session.run('foreground')
  assert.deepEqual(f.state.published, [{ cookie: next, proof: profile, fresh: true }])
  await f.session.run('verify')
  assert.equal(f.state.published.length, 1)
  assert.equal(f.state.before.length, 1)
})

test('a switch during cloud check discards the previous renewal request', async () => {
  let enter, release
  const entered = new Promise(resolve => { enter = resolve })
  const hold = new Promise(resolve => { release = resolve })
  const f = fixture({ before: async ({ current }) => {
    enter()
    await hold
    assert.equal(current(), false)
    return { publish: () => assert.fail('stale publication') }
  } })
  const run = f.session.run('startup')
  await entered
  const replacement = cookie('replacement', now, '987654')
  f.replace(replacement)
  release()
  assert.equal((await run).reason, 'stale')
  assert.equal(f.getCookie(), replacement)
  assert.deepEqual(f.state.renewals, [])
})

test('Q07 post-adoption requests join the same in-flight task without a second cloud or renewal call', async () => {
  let enter, release
  const entered = new Promise(resolve => { enter = resolve })
  const hold = new Promise(resolve => { release = resolve })
  const dueCandidate = cookie('candidate', now - 2 * day, '123456', now + day / 2)
  const f = fixture({ before: async ({ adopt, publish }) => {
    adopt(dueCandidate)
    enter()
    await hold
    return { adoptedProfile: profile, publish }
  } })
  const first = f.session.run('startup')
  await entered
  const joined = f.session.run('authFailure')
  assert.equal(first, joined)
  release()
  await first
  assert.equal(f.state.before.length, 1)
  assert.deepEqual(f.state.renewals, [dueCandidate])
})

test('same-platform conflict pauses QQ renewal without writing or publishing', async () => {
  const f = fixture({ before: async () => ({ conflict: true, publish: () => assert.fail('conflict') }) })
  assert.equal((await f.session.run('startup')).reason, 'conflict')
  assert.deepEqual(f.state.renewals, [])
  assert.deepEqual(f.state.writes, [])
})

test('manual conflict ends checking using current proof with no second verification or publish', async () => {
  const f = fixture({ before: async () => ({ conflict: true, checked: { status: 'valid', profile }, publish: () => assert.fail('conflict') }) })
  assert.equal((await f.session.run('manual')).reason, 'conflict')
  assert.deepEqual(f.state.status, [['checking', false], ['valid', true]])
  assert.deepEqual(f.state.checks, [])
  assert.deepEqual(f.state.renewals, [])
})

test('debug manual force is preserved even after same-account cloud adoption', async () => {
  const unchanged = fixture({ initial: newer })
  assert.equal((await unchanged.session.run('startup')).reason, 'not_due')
  await unchanged.session.run('manual')
  assert.deepEqual(unchanged.state.renewals, [newer])
  const adopted = fixture({ before: async ({ snapshot, adopt, publish }) => {
    if (snapshot.cookie === old) { adopt(newer); return { adoptedProfile: profile, publish } }
    return { publish }
  } })
  assert.equal((await adopted.session.run('manual')).success,true)
  assert.deepEqual(adopted.state.renewals,[newer])
})

test('auth failure on unchanged cookie remains forced; valid adopted replacement discards old failure', async () => {
  const replacement = cookie('replacement', now, '123456', now + 3 * day)
  const valid = fixture({ initial: newer, verify: async value => {
    if (value === newer) throw new cookieModule.QQAuthenticationError()
    return profile
  }, before: async ({ checked, adopt, publish }) => {
    assert.equal(checked.status, 'expired')
    adopt(replacement)
    return { adoptedProfile: profile, publish }
  } })
  assert.equal((await valid.session.run('authFailure')).reason, 'cloud')
  assert.deepEqual(valid.state.renewals, [])
  const unchanged = fixture({ initial: newer, verify: async value => {
    if (value === newer) throw new cookieModule.QQAuthenticationError()
    return profile
  } })
  await unchanged.session.run('authFailure')
  assert.deepEqual(unchanged.state.renewals, [newer])
})

test('retry backoff does not issue another preflight or QQ renewal before 30 minutes', async () => {
  const f = fixture({ renew: async () => ({ result: 'unknown' }) })
  await f.session.run('startup')
  await f.session.run('manual')
  f.advance(cookieModule.QQ_RETRY_BACKOFF - 1)
  await f.session.run('foreground')
  assert.equal(f.state.before.length, 1)
  assert.equal(f.state.renewals.length, 1)
  f.advance(1)
  await f.session.run('hourly')
  assert.equal(f.state.before.length, 2)
  assert.equal(f.state.renewals.length, 2)
})

test('not-due automatic checks and native login never perform WebDAV preflight', async () => {
  const f = fixture({ initial: newer, before: async () => assert.fail('no preflight') })
  assert.equal((await f.session.run('startup')).reason, 'not_due')
  assert.equal((await f.session.run('hourly')).reason, 'not_due')
  const native = fixture({ source: 'native', before: async () => assert.fail('native is not shared') })
  await native.session.run('startup')
  assert.deepEqual(native.state.renewals, [old])
  assert.deepEqual(native.state.published, [])
})

test('renewal rejection still publishes a previously verified local modification without repeating profile check', async () => {
  const f = fixture({ renew: async () => ({ result: 'rejected' }), before: async ({ publish }) =>
    ({ checked: { status: 'valid', profile }, deferredUpload: true, publish }) })
  await f.session.run('startup')
  assert.deepEqual(f.state.published.map(x => x.cookie), [old])
  assert.deepEqual(f.state.checks, [])
})


test('a provisional key remains pending while manual renewal encounters an account conflict', async () => {
  let conflict = false
  const f = fixture({ verify: async () => { throw Error('timeout') }, before: async ({ publish }) => conflict
    ? { conflict: true, checked: { status: 'valid', profile }, publish }
    : { publish } })
  await f.session.run('startup')
  assert.deepEqual(f.state.published, [])
  conflict = true
  assert.equal((await f.session.run('manual')).reason, 'conflict')
  assert.deepEqual(f.state.published, [])
  assert.equal(f.state.renewals.length, 1)
})

test('resolved exact QQ proof skips extra lookup outside window; due uses same context once',async()=>{
  for (const initial of [newer,old]) {
    const f=fixture({initial,before:()=>assert.fail('must reuse resolved round')})
    let finished=0
    const sync={publish:()=>{},finish:()=>{finished++}}
    const result=await f.session.run('verify',f.session.observe(),{checked:{status:'valid',profile},sync})
    assert.equal(f.state.before.length,0)
    assert.equal(f.state.renewals.length,initial===old?1:0)
    assert.equal(f.state.checks.length,initial===old?1:0)
    assert.equal(finished,1)
  }
})

test('server key expiry prefers a genuine ten-digit timestamp, else safe service lifetime', () => {
  const expiry = fields => cookieModule.qqMusicKeyExpiry({ get: name => fields[name] ?? '' })
  const created = '1700000000'
  const create = { psrf_musickey_createtime: created }
  const epoch = value => ({ psrf_musickey_expiresat: value })
  assert.equal(expiry({ ...create, key_expires_in: '120', ...epoch('9999999999') }), 9999999999000)
  for (const invalid of ['0000000000', '1700000000000', '170000000', '-700000000', '170000000x', '170000000.5']) {
    assert.equal(expiry({ ...create, keyExpiresIn: '120', ...epoch(invalid) }), 1700000120000)
  }
  assert.equal(expiry({ ...create, key_expires_in: '120', keyExpiresIn: '240' }), 1700000120000)
  for (const invalid of ['-1', '0', '1.5', 'Infinity', '1'.repeat(310)]) {
    assert.equal(expiry({ ...create, key_expires_in: invalid }), undefined)
  }
  const lastSafeSeconds = Math.floor(Number.MAX_SAFE_INTEGER / 1000)
  assert.equal(expiry({ ...create, key_expires_in: String(lastSafeSeconds - Number(created)) }), lastSafeSeconds * 1000)
  assert.equal(expiry({ ...create, key_expires_in: String(lastSafeSeconds - Number(created) + 1) }), undefined)
  assert.equal(expiry({ psrf_musickey_createtime: '1700000000000', keyExpiresIn: '120' }), undefined)
})

test('renewal uses the same service expiry as WebDAV and local timing only when unavailable', () => {
  const { qqRenewalDue, qqMusicKeyExpiry, readQQCookie, qqMusicKeyIssuedAt } = cookieModule
  const fresh = cookie('fresh', now)
  const shortLifetime = 7200000
  const dueAt = now + shortLifetime * 4 / 5
  for (const raw of [
    fresh + '; key_expires_in=7200',
    fresh + '; psrf_musickey_expiresat=1700000000000; key_expires_in=7200',
    fresh + '; psrf_musickey_expiresat=170000000; keyExpiresIn=7200',
    fresh + '; psrf_musickey_expiresat=0000000000; keyExpiresIn=7200',
  ]) {
    const parsed = readQQCookie(raw)
    assert.equal(qqMusicKeyIssuedAt(parsed), now)
    assert.equal(qqMusicKeyExpiry(parsed), now + shortLifetime)
    assert.equal(qqRenewalDue(raw, dueAt - 1, now + 3600000, parsed), false)
    assert.equal(qqRenewalDue(raw, dueAt, now + 3600000, parsed), true)
  }
  const explicit = cookie('explicit', now, '123456', now + 3 * day) + '; key_expires_in=7200'
  assert.equal(qqMusicKeyExpiry(readQQCookie(explicit)), now + 3 * day)
  assert.equal(qqRenewalDue(explicit, now + 2 * day - 1), false)
  assert.equal(qqRenewalDue(explicit, now + 2 * day), true)
  for (const raw of [
    fresh.replace('; psrf_musickey_createtime=1700000000', '') + '; keyExpiresIn=7200',
    fresh.replace('psrf_musickey_createtime=1700000000', 'psrf_musickey_createtime=1700000000000') + '; keyExpiresIn=7200',
  ]) {
    const parsed = readQQCookie(raw)
    assert.equal(qqMusicKeyIssuedAt(parsed), undefined)
    assert.equal(qqMusicKeyExpiry(parsed), undefined)
    assert.equal(qqRenewalDue(raw, dueAt - 1, now, parsed), false)
    assert.equal(qqRenewalDue(raw, dueAt, now, parsed), true)
  }
  const noLifetime = fresh.replace('; psrf_musickey_createtime=1700000000', '')
  assert.equal(qqMusicKeyExpiry(readQQCookie(noLifetime)), undefined)
  assert.equal(qqRenewalDue(noLifetime, now + 2 * day - 1, now), false)
  assert.equal(qqRenewalDue(noLifetime, now + 2 * day, now), true)
  const native = 'uin=123456; qm_keyst=fake-key; refresh_key=fake-refresh; psrf_musickey_createtime=1700000000; psrf_musickey_expiresat=1700007200'
  assert.equal(qqRenewalDue(native, now + 3 * 3600000, now + 3 * 3600000), true)
})

test('adopting a due key replaces the old failed verification even when the subsequent renewal fails', async () => {
  const candidate = cookie('candidate', now - 2 * day, '123456', now + day / 2)
  for (const result of ['rejected', 'unknown']) {
    const f = fixture({ initial: newer, verify: async value => {
      if (value === newer) throw new cookieModule.QQAuthenticationError()
      assert.fail('already verified cloud key must not be rechecked')
    }, before: async ({ checked, adopt, publish }) => {
      assert.equal(checked.status, 'expired')
      adopt(candidate)
      return { checked: { status: 'expired' }, adoptedProfile: profile, publish }
    }, renew: async () => ({ result }) })
    const status = await f.session.run('authFailure')
    assert.equal(status.reason, 'cloud')
    assert.equal(f.getCookie(), candidate)
    assert.deepEqual(f.state.checks, [[newer, 'profile']])
    assert.deepEqual(f.state.renewals, [candidate])
    assert.deepEqual(f.state.status.at(-1), ['valid', false])
    assert.equal(f.state.before.length, 1)
  }
})

test('QQ verified rotation passes the preflight remote predecessor into the atomic local write', async () => {
  const f=fixture({before:async({publish})=>({publish,remoteHash:'observed-cloud-hash'})})
  assert.equal((await f.session.run('startup')).success,true)
  assert.equal(f.state.observedRemote,'observed-cloud-hash')
  assert.equal(f.state.published.length,1)
})

test('resolving a same-account conflict resumes the original manual force, not a routine not-due check',async()=>{
  const f=fixture({initial:newer,before:async({publish})=>({conflict:true,checked:{status:'valid',profile},publish})})
  assert.equal((await f.session.run('manual')).reason,'conflict')
  assert.deepEqual(f.state.renewals,[])
  const snapshot=f.session.observe()
  await f.session.resume(snapshot,{status:'valid',profile},{publish(){}})
  assert.deepEqual(f.state.renewals,[newer])
})
