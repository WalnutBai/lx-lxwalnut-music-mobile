import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import ts from 'typescript'

const qq = 'uin=1234567; qqmusic_key=fixture-key; psrf_qqopenid=fixture-open; psrf_qqaccess_token=fixture-access; psrf_qqrefresh_token=fixture-refresh'
const qqNext = qq.replace('fixture-key', 'fixture-new')
const native = 'uin=1234567; qqmusic_key=fixture-native; refresh_key=native-fixture'
const wy = 'MUSIC_U=fixture-wy'
const kg = 'userid=2345678; token=fixture-kg'
const qqKey = 'common.tx_cookie'
const srcKey = 'common.tx_cookie_source'
const wyKey = 'common.wy_cookie'
const kgKey = 'common.kg_cookie'
const md5 = body => createHash('md5').update(body).digest('hex')

const scripts = new Map()
const compile = path => {
  if (scripts.has(path)) return scripts.get(path)
  const file = new URL(`../../src/${path}`, import.meta.url)
  const result = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file.pathname,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  })
  assert.deepEqual(result.diagnostics, [])
  const execute = new Function('exports', 'require', 'module', 'global', 'console', 'setInterval', result.outputText)
  scripts.set(path, execute)
  return execute
}

function fixture({ settings = {}, records = {}, realMerge = false } = {}) {
  const state = { setting: {
    [qqKey]: '', [srcKey]: '', [wyKey]: '', [kgKey]: '', 'sync.webdav.syncCookies': true, 'sync.webdav.url': 'fixture',
    ...settings,
  } }
  const calls = []
  const prompts = new Map()
  const env = {
    state_event: new EventEmitter(),
    app_event: Object.assign(new EventEmitter(), { webdavSyncChanged() {} }),
  }
  let renewal
  let startupSync
  const startupEvents = []
  const store = new Map([['platform_account_profiles_v1', JSON.stringify(records)]])
  const all = new Map()
  const validate = (platform, fallback) => async (cookie, isolated) => {
    calls.push({ platform, cookie, isolated })
    return prompts.get(platform) ? prompts.get(platform)(cookie, isolated) : fallback
  }
  const quietConsole = { log() {}, warn() {} }
  const load = path => {
    if (all.has(path)) return all.get(path)
    const module = { exports: {} }
    compile(path)(module.exports, mockRequire, module, env, quietConsole, () => 0)
    all.set(path, module.exports)
    return module.exports
  }
  const mockRequire = name => {
    switch (name) {
      case '@/config/constant': return { SIDEBAR_NAV_IDS: [], storageDataPrefix: { setting: 'setting' } }
      case '@/config/defaultSetting': return {
        [qqKey]: '', [srcKey]: '', [wyKey]: '', [kgKey]: '', 'sync.webdav.syncCookies': true, 'sync.webdav.url': '',
        'sync.webdav.cookieIntents': {}, 'common.navOrder': [], 'common.showExitBtn': true,
        'common.homeFeedSource': 'wy', 'common.myPageSource': 'local',
      }
      case '@/plugins/storage': case '@/core/bgTune': case './migrateSetting': case './migrate': case '@/utils': return {}
      case '@/utils/wyCookieNativeSync': return { enqueueWyCookieNativeSync() {} }
      case './sync/webdavSync': return {
        syncStartupCookies: async () => {startupEvents.push('start');return startupSync?.()},
        getStartupCookieOutcome: (platform,result) => result?.outcomes?.[platform],
      }
      case './sync/webdavCookieIntent': case './webdavCookieIntent': return load('core/sync/webdavCookieIntent.ts')
      case './webdavSharedState': return { contentTarget: s => ({ key: s['sync.webdav.path'] ?? 'fixture' }), digest: x => createHash('sha256').update(JSON.stringify(x)).digest('hex') }
      case './manualCookieReplacement': return load('core/manualCookieReplacement.ts')
      case './qqCookie': case '@/utils/musicSdk/tx/qqCookie': return load('utils/musicSdk/tx/qqCookie.ts')
      case '@/utils/musicSdk/tx/qqSession': return load('utils/musicSdk/tx/qqSession.ts')
      case '@/utils/cookie': return load('utils/cookie.ts')
      case '@/core/platformAccount': return load('core/platformAccount.ts')
      case '@/store/setting/state': return state
      case 'react': return {}
      case 'react-native': return { AppState: { addEventListener() {} } }
      case 'node-forge': return {
        md: { sha256: { create: () => {
          const hash = createHash('sha256')
          return { update(data) { hash.update(data); return this }, digest() {
            return { toHex: () => hash.digest('hex') }
          } }
        } } },
      }
      case '@/utils/musicSdk/tx/login': return { requestQQCredentialRenewal: async () => renewal }
      case '@/utils/musicSdk/tx/qqSessionAccess': return { bindQQSession() {} }
      case '@/core/platformPlaylistSession': return {
        capturePlaylistAccount: platform => ({ platform, version: 1, cookie: state.setting['common.' + platform + '_cookie'] }),
        isCurrentPlaylistAccount: account => state.setting['common.' + account.platform + '_cookie'] === account.cookie,
      }
      case '@/utils/musicSdk/tx/user': return { getUserInfo: validate('tx', { uin: '1234567', verifiedAccountId: '1234567' }) }
      case '@/utils/musicSdk/kg/user': return { getUserInfo: validate('kg', { userId: '2345678' }) }
      case '@/utils/musicSdk/wy/user': return { getUserInfo: validate('wy', { userId: '3456789' }), refreshLoginToken: async () => { startupEvents.push('renew-wy'); return {success:true} } }
      case '@/utils/tools': return { toMD5: md5 }
      case '@/utils/log': return {}
      case '@/store/setting/action': return { flushSetting() {} }
      case '@/core/common': return { updateSetting(patch, origin) {
        if (realMerge) state.setting = load('config/setting.ts').updateSetting(patch).setting
        else Object.assign(state.setting, patch)
        env.state_event.emit('configUpdated', Object.keys(patch), patch, origin)
      } }
      case '@react-native-async-storage/async-storage': return {
        getItem: async key => store.get(key),
        setItem: async (key, value) => store.set(key, value),
      }
      default: throw new Error(`Unexpected test dependency ${name}`)
    }
  }
  return { ...load('core/sync/webdavCookies.ts'), account: load('core/platformAccount.ts'),
    state, calls, prompts, load, store, env, startupEvents, setStartupSync(fn){startupSync=fn}, setRenewal(value) { renewal = value } }
}

const parsed = (api, platform, cookie, source) =>
  api.projectWebDAVCookies({ [`common.${platform}_cookie`]: cookie, [srcKey]: source })[platform]

test('shared projection keeps only eligible platform credentials; including source on native does not hide its native marker', () => {
  const api = fixture()
  assert.equal(parsed(api, 'tx', qq).source, 'web')
  assert.equal(parsed(api, 'tx', qq, 'native'), undefined)
  assert.equal(parsed(api, 'tx', native, 'web'), undefined)
  assert.equal(parsed(api, 'tx', 'uin=1234567; qqmusic_key=key'), undefined)
  assert.equal(parsed(api, 'kg', 'userid=2345678; KugooID=3456789; token=fixture'), undefined)
  assert.equal(parsed(api, 'wy', 'MUSIC_A=anonymous'), undefined)
  assert.deepEqual(api.projectWebDAVCookies([]), {})
})

test('QQ local and remote projection normalize the already parsed fields exactly once per candidate', () => {
  const raw = 'Cookie: ' + qq + '; QQMusic_Key=latest==&value=1; qqmusic_key=undefined; invalid name=x'
  const normalized = qq.replace('qqmusic_key=fixture-key', 'QQMusic_Key=latest==&value=1')
  const api = fixture({ settings: { [qqKey]: raw, [srcKey]: 'web' } })
  const cookieModule = api.load('utils/musicSdk/tx/qqCookie.ts')
  const parse = cookieModule.parseQQCookie
  let count = 0
  cookieModule.parseQQCookie = value => { count++; return parse(value) }
  assert.equal(api.getLocalWebDAVCookieState('tx').entry.cookie, normalized)
  assert.equal(count, 1)
  const remote = api.getRemoteWebDAVCookieState('tx', { [qqKey]: raw, [srcKey]: 'web' })
  assert.equal(remote.entry.cookie, normalized)
  assert.equal(remote.entry.accountId, '1234567')
  assert.equal(count, 2)
  assert.equal(parsed(api, 'tx', raw, 'web').cookie, normalized)
  assert.equal(count, 3)
  assert.equal(api.calls.length, 0)
})

test('existing per-platform changes replace whole cookies and source but not other or unknown fields', () => {
  const api = fixture()
  const remote = { [qqKey]: qq, [srcKey]: 'legacy', [wyKey]: wy, other: { localOnly: true } }
  const updated = api.buildWebDAVCookieUpload(remote, {
    tx: parsed(api, 'tx', qqNext),
    wy: { cookie: '' },
  })
  assert.deepEqual(updated, { ...remote, [qqKey]: qqNext, [srcKey]: 'web' })
  assert.equal(remote[srcKey], 'legacy')
  assert.equal(api.calls.length, 0)
})

test('only recognized QQ and KG identities compare across changed credentials; summaries mask usernames and credentials', () => {
  const api = fixture()
  const a = parsed(api, 'tx', qq)
  assert.equal(api.compareWebDAVCookieAccounts(a, parsed(api, 'tx', qqNext)), 'same')
  assert.equal(api.compareWebDAVCookieAccounts(a, parsed(api, 'tx', 'wxuin=1234567; qm_keyst=W_Xfixture')), 'different')
  assert.equal(api.compareWebDAVCookieAccounts(a, parsed(api, 'tx', qq.replace('1234567', '7654321'))), 'different')
  assert.equal(api.compareWebDAVCookieAccounts(parsed(api, 'wy', wy), parsed(api, 'wy', wy + '-2')), 'unknown')
  const description = api.describeWebDAVCookie('tx', a)
  assert.match(description, /尾号 4567/)
  assert.ok(!description.includes('1234567'))
  assert.ok(!description.includes('fixture'))
})

test('C01 raw Cookie projection does not trust historical valid or trigger extra verification', async () => {
  const inheritedValid = { cookieHash: md5(qq), status: 'valid', profile: { userId: '1234567' }, verifiedForWebDAV: true }
  const api = fixture({ settings: { [qqKey]: qq, [srcKey]: 'web' }, records: { tx: inheritedValid } })
  const side = api.getLocalWebDAVCookieState('tx')
  assert.equal(side.kind, 'cookie')
  assert.equal(side.proof, undefined)
  api.prompts.set('tx', () => { throw new Error('temporary failure') })
  const checked = await api.verifyCookieSide('tx', side)
  assert.equal(checked.proof.status, 'unavailable')
  assert.equal(api.calls[0].isolated, 'manual')
  api.state.setting[srcKey] = 'native'
  assert.equal(api.getLocalWebDAVCookieState('tx').kind, 'native')
})

test('a provisional QQ renewal remains local but cannot upload until verified', async () => {
  const api = fixture({ settings: { [qqKey]: qq, [srcKey]: 'web' }, records: {
    tx: { cookieHash: md5(qq), status: 'valid', verifiedForWebDAV: true, profile: { userId: '1234567' } },
  } })
  api.prompts.set('tx', () => { throw new Error('temporary failure') })
  api.setRenewal({ result: 'ok', cookie: qqNext })
  const renewal = await api.account.renewCurrentQQAccount()
  assert.equal(renewal.success, true)
  assert.equal(api.state.setting[qqKey], qqNext)
  const candidate = await api.verifyCookieSide('tx', api.getLocalWebDAVCookieState('tx'))
  assert.equal(api.chooseCookieDirection(candidate, { kind: 'empty' }, 'next', '', {}, 'sync'), 'unavailable')
})
test('empty cloud fields and an active native login do not initiate replacement or network validation', async () => {
  const api = fixture({ settings: { [qqKey]: native, [srcKey]: 'native', [kgKey]: kg } })
  assert.equal(await api.applyWebDAVCookieDownload('tx', parsed(api, 'tx', qq)), 'stale')
  assert.equal(await api.applyWebDAVCookieDownload('kg', { cookie: '' }), 'invalid')
  assert.equal(api.state.setting[qqKey], native)
  assert.equal(api.state.setting[kgKey], kg)
  assert.equal(api.calls.length, 0)
})

test('manual remote restore validates before atomic credential/source commit; wrapper does not cover network wait', async () => {
  const api = fixture({ settings: { [srcKey]: 'native' } })
  const entry = parsed(api, 'tx', qq)
  let finish
  api.prompts.set('tx', () => new Promise(resolve => { finish = resolve }))
  let calls = 0
  const result = api.applyWebDAVCookieDownload('tx', entry, () => true, '1234567',
    apply => { calls++; apply() })
  await new Promise(setImmediate)
  assert.equal(api.state.setting[qqKey], '')
  assert.equal(calls, 0)
  finish({ uin: '1234567', verifiedAccountId: '1234567' })
  assert.equal(await result, 'saved')
  assert.equal(api.state.setting[qqKey], qq)
  assert.equal(api.state.setting[srcKey], 'web')
  assert.equal(calls, 1)
  assert.equal(api.calls[0].isolated, 'manual')
})

test('validated identity mismatch, service error, target switch, and a newer manual login never commit the stale candidate', async () => {
  const api = fixture({ settings: { [wyKey]: wy } })
  api.prompts.set('wy', async () => ({ userId: '1111111' }))
  assert.equal(await api.applyWebDAVCookieDownload('wy', { cookie: 'MUSIC_U=next' }, () => true, '9999999'), 'invalid')
  assert.equal(api.calls[0].isolated, true)
  api.prompts.set('wy', () => { throw new Error('temporarily offline') })
  assert.equal(await api.applyWebDAVCookieDownload('wy', { cookie: 'MUSIC_U=next' }), 'unavailable')
  assert.equal(api.state.setting[wyKey], wy)

  let finish
  let current = true
  api.prompts.set('wy', () => new Promise(resolve => { finish = resolve }))
  const task = api.applyWebDAVCookieDownload('wy', { cookie: 'MUSIC_U=next' }, () => current)
  await new Promise(setImmediate)
  current = false
  finish({ userId: '3456789' })
  assert.equal(await task, 'stale')
  assert.equal(api.state.setting[wyKey], wy)

  api.prompts.set('wy', () => new Promise(resolve => { finish = resolve }))
  const edited = api.account.replaceManualPlatformCookie('wy', 'MUSIC_U=manual')
  await new Promise(setImmediate)
  assert.equal(await api.applyWebDAVCookieDownload('wy', { cookie: 'MUSIC_U=next' }), 'stale')
  finish({ userId: '3456789' })
  assert.equal(await edited, 'saved')
  assert.equal(api.state.setting[wyKey], 'MUSIC_U=manual')
})

test('KG uses isolated profile validation and validates the returned identity', async () => {
  const api = fixture()
  api.prompts.set('kg', async () => ({ userId: '2345678' }))
  assert.equal(await api.applyWebDAVCookieDownload('kg', parsed(api, 'kg', kg)), 'saved')
  assert.equal(api.calls[0].isolated, true)
  assert.equal(api.state.setting[kgKey], kg)
  api.prompts.set('kg', async () => ({ userId: '3456789' }))
  assert.equal(await api.applyWebDAVCookieDownload('kg', parsed(api, 'kg', kg + '-new')), 'invalid')
  assert.equal(api.state.setting[kgKey], kg)
})

test('KG builds an isolated HTTPS profile request with the candidate only; errors cannot fall back to the legacy transport', async () => {
  const requests = []
  let reply = { statusCode: 200, body: { status: 1, userId: '2345678' } }
  const module = { exports: {} }
  compile('utils/musicSdk/kg/utils/api.ts')(module.exports, name => {
    switch (name) {
      case 'axios': return options => {
        requests.push(['legacy', options])
        return Promise.resolve({ data: { status: 1, userId: '2345678' } })
      }
      case 'react-native-quick-md5': return { stringMd5: md5 }
      case '@craftzdog/react-native-buffer': return { Buffer }
      case './crypto': return { cryptoRSAEncrypt: () => 'fixture-encrypted' }
      case '@/utils/request': return { fetchIsolatedProfile: async (url, options) => {
        requests.push(['isolated', url, options])
        return reply
      } }
      case './shared': return { generateMid: () => 'fixture-mid' }
      case '@/utils/accountInfo': return { extractAccountInfo: body => body, normalizeAccountAvatar: value => value }
      case '@/utils/common': case '@/utils/hooks/useCookieGuard': return {}
      default: throw new Error(`Unexpected KG test dependency ${name}`)
    }
  }, module, { lx: {} }, console)

  assert.equal((await module.exports.getUserInfo(kg, true)).success, true)
  const [[transport, url, options]] = requests
  assert.equal(transport, 'isolated')
  assert.equal(url, 'https://relation.user.kugou.com/v1/get_my_userinfo')
  assert.equal(options.headers.Cookie, 'userid=2345678; token=fixture-kg; mid=fixture-mid')
  reply = { statusCode: 200, body: { status: 1 } }
  assert.equal((await module.exports.getUserInfo(kg, true)).success, false, 'missing identity is not accepted')
  reply = { statusCode: 301 }
  assert.equal((await module.exports.getUserInfo(kg, true)).success, false)
  assert.equal(requests.some(([method]) => method === 'legacy'), false)
})

test('C08 empty draft restores current value and explicit clear records target-specific logout', async () => {
  const api = fixture({ settings: { [qqKey]: qq, [srcKey]: 'web' }, records: {
    tx: { cookieHash: md5(qq), status: 'valid', verifiedForWebDAV: true, profile: { userId: '1234567', verifiedAccountId: '1234567' } },
  } })
  assert.equal(await api.account.replaceManualPlatformCookie('tx', ''), 'unchanged')
  assert.equal(api.state.setting[qqKey], qq)
  assert.equal(api.getLocalWebDAVCookieState('tx').kind, 'cookie')
  assert.equal(await api.account.clearManualPlatformCookie('tx'), 'saved')
  assert.equal(api.state.setting[qqKey], '')
  assert.deepEqual(api.getLocalWebDAVCookieState('tx').identity, { accountId: '1234567', accountKind: 'qq' })
  api.state.setting['sync.webdav.path'] = 'different'
  assert.equal(api.getLocalWebDAVCookieState('tx').kind, 'empty')
  delete api.state.setting['sync.webdav.path']
  assert.equal(api.getLocalWebDAVCookieState('tx').kind, 'logout')
})

test('C02 validated exact candidate installs without a second getUserInfo', async () => {
  const api = fixture()
  const candidate = api.getRemoteWebDAVCookieState('tx', { [qqKey]: qq }, {})
  const verified = await api.verifyCookieSide('tx', candidate)
  assert.equal(verified.proof.status, 'valid')
  assert.equal(await api.applyWebDAVCookieDownload('tx', verified.entry, () => true,
    verified.entry.accountId, undefined, verified.proof), 'saved')
  assert.equal(api.calls.length, 1)
  assert.equal(api.state.setting[qqKey], qq)
})

test('explicit logout intent survives production settings merge and restart restoration', async () => {
  const api = fixture({ realMerge: true, settings: { [qqKey]: qq, [srcKey]: 'web' }, records: {
    tx: { cookieHash: md5(qq), status: 'valid', verifiedForWebDAV: true, profile: { userId: '1234567', verifiedAccountId: '1234567' } },
  } })
  assert.equal(await api.account.clearManualPlatformCookie('tx'), 'saved')
  assert.equal(api.state.setting[qqKey], '')
  assert.equal(api.getLocalWebDAVCookieState('tx').kind, 'logout')
  const stored = JSON.parse(JSON.stringify(api.state.setting))
  api.state.setting = api.load('config/setting.ts').updateSetting(stored, true).setting
  assert.equal(api.getLocalWebDAVCookieState('tx').kind, 'logout')
  assert.deepEqual(api.getLocalWebDAVCookieState('tx').identity, { accountId: '1234567', accountKind: 'qq' })
})

test('a later nonisolated profile cannot replace the exact identity used for explicit logout', async () => {
  const api = fixture({ realMerge: true, settings: { [wyKey]: wy } })
  api.prompts.set('wy', (_cookie, isolated) => ({ userId: isolated ? '1111111' : '2222222' }))
  assert.equal((await api.account.verifyWebDAVCookieCandidate('wy', wy)).status, 'valid')
  await api.account.checkPlatformAccount('wy')
  assert.equal(await api.account.clearManualPlatformCookie('wy'), 'saved')
  assert.deepEqual(api.getLocalWebDAVCookieState('wy').identity, { accountId: '1111111', accountKind: undefined })
})

test('while sync is off, a new explicit logout cannot resurrect an old unsent remote deletion', async () => {
  const api = fixture({ settings: { [qqKey]: qq, [srcKey]: 'web' }, records: {
    tx: { cookieHash: md5(qq), status: 'valid', verifiedForWebDAV: true, profile: { userId: '1234567', verifiedAccountId: '1234567' } },
  } })
  await api.account.clearManualPlatformCookie('tx')
  assert.equal(api.getLocalWebDAVCookieState('tx').identity.accountId, '1234567')
  api.state.setting['sync.webdav.syncCookies'] = false
  assert.equal(await api.account.replaceManualPlatformCookie('tx', qqNext), 'saved')
  assert.equal(api.getLocalWebDAVCookieState('tx').explicitLogin, true)
  await api.account.clearManualPlatformCookie('tx')
  api.state.setting['sync.webdav.syncCookies'] = true
  assert.equal(api.getLocalWebDAVCookieState('tx').kind, 'logout')
  assert.equal(api.getLocalWebDAVCookieState('tx').identity, undefined)
})

test('an isolated identity learned during a pending normal profile check survives its later error', async () => {
  const api = fixture({ realMerge: true, settings: { [wyKey]: wy } })
  let rejectOrdinary
  api.prompts.set('wy', (_cookie, isolated) => isolated ? { userId: '1111111' } :
    new Promise((_, reject) => { rejectOrdinary = reject }))
  const ordinary = api.account.checkPlatformAccount('wy')
  await new Promise(setImmediate)
  await api.account.verifyWebDAVCookieCandidate('wy', wy)
  rejectOrdinary(new Error('temporary failure'))
  await ordinary
  assert.equal(await api.account.clearManualPlatformCookie('wy'), 'saved')
  assert.equal(api.getLocalWebDAVCookieState('wy').identity.accountId, '1111111')
})

test('actual NetEase Cookie renewal event atomically saves a retry intent and dispatches only one scoped writeback', async () => {
  const next=wy.replace('fixture-wy','fixture-renewed')
  const api=fixture({settings:{[wyKey]:wy,'sync.webdav.autoSync':true}})
  await api.account.initPlatformAccounts()
  const writes=[]
  const changes=[]
  api.env.app_event.on('webdavCookieRenewed',p=>writes.push(p))
  api.env.state_event.on('configUpdated',(keys,patch,origin)=>changes.push({keys,patch,origin}))
  api.env.app_event.emit('wy-cookie-set',next,'renewal',wy)
  assert.equal(api.state.setting[wyKey],next)
  assert.deepEqual(writes,['wy'])
  assert.equal(changes.length,1)
  assert.equal(changes[0].origin,'webdav')
  const intent=Object.values(api.state.setting['sync.webdav.cookieIntents'])[0]
  assert.equal(intent.kind,'renewal')
  assert.match(intent.before,/^[0-9a-f]{64}$/)
  assert.match(intent.after,/^[0-9a-f]{64}$/)
  assert.doesNotMatch(JSON.stringify(intent),/fixture-wy|fixture-renewed/)
  api.env.app_event.emit('wy-cookie-set',wy,'login')
  assert.equal(Object.values(api.state.setting['sync.webdav.cookieIntents'])[0].kind,'login')
  assert.deepEqual(writes,['wy'])
})

test('fresh isolated proof of current Cookie replaces a cached account error and saves valid status', async () => {
  const api=fixture({settings:{[wyKey]:wy}, records:{wy:{cookieHash:md5(wy),status:'error',profile:null}}})
  const proof=await api.account.verifyWebDAVCookieCandidate('wy',wy)
  assert.equal(proof.status,'valid')
  const stored=JSON.parse(api.store.get('platform_account_profiles_v1'))
  assert.equal(stored.wy.status,'valid')
  assert.equal(api.calls.length,1)
})

test('actual account initialization waits for Cookie completion, reuses current valid proof, and still forces NetEase startup renewal', async () => {
  const api=fixture({settings:{[wyKey]:wy,[kgKey]:kg,'sync.webdav.autoSync':true},
    records:{wy:{cookieHash:md5(wy),status:'error',profile:null}}})
  let release
  api.setStartupSync(async () => {
    await new Promise(resolve=>{release=resolve})
    const proof=await api.account.verifyWebDAVCookieCandidate('wy',wy)
    return {outcomes:{wy:{proof,conflict:false}}}
  })
  const initializing=api.account.initPlatformAccounts()
  while(!release) await new Promise(setImmediate)
  assert.deepEqual(api.startupEvents,['start'])
  assert.deepEqual(api.calls,[])
  release()
  await initializing
  assert.deepEqual(api.startupEvents,['start','renew-wy'])
  assert.equal(api.calls.filter(x=>x.platform==='wy').length,1)
  assert.equal(api.calls.filter(x=>x.platform==='kg').length,1)
  assert.equal(JSON.parse(api.store.get('platform_account_profiles_v1')).wy.status,'valid')
})

test('startup account conflict pauses only its platform: other platform checks continue', async () => {
  const api=fixture({settings:{[wyKey]:wy,[kgKey]:kg,'sync.webdav.autoSync':true}})
  api.setStartupSync(async()=>({outcomes:{wy:{conflict:true}}}))
  await api.account.initPlatformAccounts()
  assert.deepEqual(api.startupEvents,['start'])
  assert.equal(api.calls.filter(x=>x.platform==='wy').length,0)
  assert.equal(api.calls.filter(x=>x.platform==='kg').length,1)
})
