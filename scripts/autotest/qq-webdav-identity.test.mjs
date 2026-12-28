import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const ts = require('typescript')
const base = new URL('../../src/', import.meta.url)

const cookie = (id, key, expires, kind = 'qq') =>
  `uin=${id}; qm_keyst=${key}; psrf_qqopenid=fixture; psrf_qqaccess_token=fixture; psrf_qqrefresh_token=fixture; psrf_musickey_expiresat=${expires}` +
  (kind === 'wechat' ? `; wxuin=${id}; login_type=wechat` : '')

function fixture() {
  const responses = new Map()
  const cache = new Map()
  let user
  const mocks = {
    'node-forge': {},
    '@/store/setting/state': { setting: {} },
    '@/store/setting/action': {},
    '@/utils/log': {},
    '@/core/platformAccount': {
      verifyWebDAVCookieCandidate: async (platform, raw) => {
        assert.equal(platform, 'tx')
        try {
          return { status: 'valid', cookie: raw, profile: await user.getUserInfo(raw, 'manual') }
        } catch (err) {
          return { status: err.name === 'Error' && err.message.includes('暂无法验证') ? 'invalid' : 'unavailable' }
        }
      },
    },
    './webdavCookieIntent': {},
    './webdavSharedState': {},
    '@/utils/cookie': {},
    '@/store/user/state': {},
    '../../request': {},
    './utils/crypto': {},
    './qqSessionAccess': { hasQQAuthenticationRejection: value => value?.code === 1000 },
    './qqAuthRequest': {
      postQQAuth: async (raw, _wire, _query, isolated) => {
        assert.equal(isolated, true)
        assert.ok(responses.has(raw))
        return {statusCode: 200, body: {code: 0, req_0: {code: 0, data: {info: responses.get(raw)}}}}
      },
    },
    './musicSearch': {},
    './qqTrackIdentity': {},
    './qqDiss': {},
  }
  function load(id) {
    if (Object.hasOwn(mocks,id)) return mocks[id]
    if (id === './login') return { parseQQCookieCredential: load('./qqCookie').parseQQCookieCredential }
    id = ({
      './qqCookie': 'utils/musicSdk/tx/qqCookie.ts',
      '@/utils/musicSdk/tx/qqCookie': 'utils/musicSdk/tx/qqCookie.ts',
      '@/utils/accountInfo': 'utils/accountInfo.ts',
    })[id] ?? id
    if (cache.has(id)) return cache.get(id)
    const compiled = ts.transpileModule(readFileSync(new URL(id, base), 'utf8'), {
      compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true},
    })
    const exports = {}
    cache.set(id,exports)
    new Function('require','exports',compiled.outputText)(load,exports)
    return exports
  }
  user = load('utils/musicSdk/tx/user.ts').default
  const sync = load('core/sync/webdavCookies.ts')
  const side = async (raw, info) => {
    responses.set(raw, info)
    const entry = sync.getRemoteWebDAVCookieState('tx', {'common.tx_cookie':raw, 'common.tx_cookie_source':'web'})
    return sync.verifyCookieSide('tx', entry)
  }
  const choose = (L,R, mode='sync', renewal) => sync.chooseCookieDirection(L,R,'local','remote',{},mode,renewal)
  return {side, choose}
}

test('verified self-profile aliases support expiry comparison without another request',async()=>{
  const {side,choose} = fixture()
  for (const alias of ['str_musicid','uin','musicid','userId','userid','user_id']) {
    const L = await side(cookie('12345','new',1798704000), {nick:'same',[alias]:'o0012345'})
    const R = await side(cookie('12345','old',1798531200), {[alias]:12345})
    assert.equal(L.entry.accountId,'12345')
    assert.equal(R.entry.accountId,'12345')
    assert.equal(choose(L,R),'upload')
    assert.equal(choose(R,L),'download')
    assert.equal(choose(L,R,'download'),'download')
    assert.equal(choose(L,R,'sync',{before:'remote',after:'local'}),'upload')
  }
})

test('same nickname without authenticated IDs, generic IDs and mismatched aliases cannot identify account',async()=>{
  const {side,choose} = fixture()
  for (const info of [
    {nick:'same'},
    {nick:'same',id:'12345'},
    {nick:'same',userId:'99999'},
    {nick:'same',userId:Number.MAX_SAFE_INTEGER+1},
  ]) {
    const L = await side(cookie('12345','new',1798704000),info)
    const R = await side(cookie('12345','old',1798531200),info)
    assert.equal(L.proof.status,'valid')
    assert.equal(R.proof.status,'valid')
    assert.equal(L.entry.accountId,undefined)
    assert.equal(R.entry.accountId,undefined)
    assert.equal(choose(L,R),'conflict')
  }
})

test('different verified accounts and QQ/WeChat namespaces retain conflict',async()=>{
  const {side,choose} = fixture()
  const L = await side(cookie('12345','new',1798704000),{nick:'same',userId:'12345'})
  const R = await side(cookie('99999','old',1798531200),{nick:'same',userId:'99999'})
  assert.equal(choose(L,R),'conflict')
  const W = await side(cookie('12345','W_X-old',1798531200,'wechat'),{nick:'same',userId:'12345'})
  assert.equal(W.entry.accountId,'12345')
  assert.equal(W.entry.accountKind,'wechat')
  assert.equal(choose(L,W),'conflict')
})

test('exact QQ renewal predecessor is safe only in automatic direction, not arbitrary observed or conflicting identities', async()=>{
  const {side,choose} = fixture()
  const L = await side(cookie('12345','new',1798704000),{nick:'same'})
  const R = await side(cookie('12345','old',1798531200),{nick:'same'})
  const renewal = {kind:'renewal',before:'remote',after:'local'}
  assert.equal(choose(L,R,'sync',renewal),'upload')
  assert.equal(choose(L,R,'inspect',renewal),'upload')
  for (const mode of ['upload','download','resolve']) assert.equal(choose(L,R,mode,renewal),'conflict')
  assert.equal(choose(L,R,'sync',{...renewal,before:'other',observedRemote:'remote'}),'conflict')
  assert.equal(choose(L,R,'sync',{...renewal,after:'other'}),'conflict')
  const verifiedL = await side(cookie('12345','new',1798704000),{nick:'same',uin:'12345'})
  const verifiedR = await side(cookie('99999','old',1798531200),{nick:'same',uin:'99999'})
  assert.equal(choose(verifiedL,verifiedR,'sync',renewal),'conflict')
  const W = await side(cookie('12345','W_X-old',1798531200,'wechat'),{nick:'same'})
  assert.equal(choose(L,W,'sync',renewal),'conflict')
})
