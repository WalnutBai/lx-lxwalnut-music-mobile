import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const base = new URL('../../src/', import.meta.url)
const load = (path, deps, env = {}) => {
  const { outputText, diagnostics } = ts.transpileModule(readFileSync(new URL(path,base),'utf8'), {
    fileName:path, reportDiagnostics:true,
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
  })
  assert.deepEqual(diagnostics,[])
  const exports={}
  new Function('require','exports',...Object.keys(env),outputText)(id=>{
    assert.ok(Object.hasOwn(deps,id),id);return deps[id]
  },exports,...Object.values(env))
  return exports
}
const cookie = value => 'MUSIC_U='+value+'; __csrf=fixture'
const old = cookie('old'), cloud = cookie('cloud'), next = cookie('next')
const proof = value => ({status:'valid',cookie:value,profile:{verifiedAccountId:'account-a',userId:'account-a'}})
const wait = () => new Promise(resolve=>setImmediate(resolve))
const fixture = ({auto=true, preflight, renew, validate}={}) => {
  const settings={'common.wy_cookie':old,'sync.webdav.autoSync':auto,'sync.webdav.syncCookies':true,'sync.webdav.url':'fixture'}
  const state={requests:[],proofs:[],preflights:[],writes:[],published:[],sequence:[],timers:[],target:true}
  let now=1700000000000
  const date=class extends Date {static now(){return now}}
  const session=load('core/platformPlaylistSession.ts',{
    '@/store/setting/state':{setting:settings},
    '@/utils/musicSdk/tx/qqSessionAccess':{},
  })
  const set = value => {settings['common.wy_cookie']=value;session.capturePlaylistAccount('wy')}
  const context = {
    remoteHash:'old-hash',proof:proof(cloud), conflict:false,
    sameTarget:()=>state.target, finish(){state.finished=(state.finished??0)+1},
    publish:(value,checked,current)=>{
      if(state.target && current())state.published.push([value,checked.cookie])
    },
  }
  const accounts={
    waitForStartupCookieSync:()=>undefined,
    rememberedIdentity:()=>({accountId:'account-a'}),
    verifyWebDAVCookieCandidate:async(_p,c)=>{state.proofs.push(c);return validate?validate(c):proof(c)}
  }
  const sdk=load('utils/musicSdk/wy/user.js',{
    '@/core/platformPlaylistSession':session,
    '@/utils/cookie':{sanitizeCookie:value=>value,normalizeWyCookie:(value,{MUSIC_U,__csrf})=>cookie(MUSIC_U).replace('fixture',__csrf||'fixture')},
    '../../request':{httpFetch:()=>({promise:Promise.resolve({statusCode:200,body:{code:200,account:{id:1}}})})},
    './utils/crypto':{weapi:()=>({params:'params',encSecKey:'key'})},
    './utils':{readCookieField:(value,key)=>new RegExp(key+'=([^;]+)').exec(value)?.[1]},
    '@/utils/data':{},'@/utils/tools':{},'@/utils/log':{log:{error(){}}},
    '@/utils/wyRenewal':{requestWyRenewal:async value=>{
      state.requests.push(value);state.sequence.push('renew');return renew?renew(value):{code:200,musicU:'next',csrf:'fixture'}
    }},
    '@/store/setting/state':{setting:settings},'@/store/user/action':{},
    '@/utils/accountInfo':{extractAccountInfo:()=>({name:'fixture',userId:'account-a'})},
    '@/core/platformAccount':accounts,
    '@/core/sync/webdavSync':{prepareWebDAVCookieRenewal:async(p,current,_proof,start,transition,resolved)=>{
      state.preflights.push({p,start,resolved});state.sequence.push('preflight')
      return preflight?preflight({current,transition,context,set}):context
    }},
  },{
    global:{app_event:{emit:(event,value,reason,before,ctx)=>{
      assert.equal(event,'wy-cookie-set');assert.equal(reason,'renewal')
      settings['common.wy_cookie']=value
      state.writes.push([before,value])
      if(ctx?.proof?.status==='valid' && ctx.sameTarget())ctx.publish(value,ctx.proof)
    }}},
    Date:date,setTimeout:()=>1,clearTimeout:()=>{},setInterval:(fn,ms)=>{state.timers.push({fn,ms});return state.timers.length},
  }).default
  return {sdk,state,settings,session,set,advance:ms=>{now+=ms}}
}

test('B05 cloud adoption in startup still forces NetEase renewal and writes exact same-platform result',async()=>{
  const f=fixture({preflight:({transition,context,set})=>{transition.commit(cloud,true,()=>set(cloud));return context}})
  const version=f.session.capturePlaylistAccount('wy').version
  const startup={outcomes:{wy:{proof:proof(cloud)}}}
  assert.equal((await f.sdk.refreshLoginToken(old,true,startup)).success,true)
  assert.deepEqual(f.state.sequence,['preflight','renew'])
  assert.equal(f.state.preflights[0].start,startup)
  assert.deepEqual(f.state.requests,[cloud])
  assert.deepEqual(f.state.proofs,[next])
  assert.deepEqual(f.state.writes,[[cloud,next]])
  assert.deepEqual(f.state.published,[[next,next]])
  assert.equal(f.session.capturePlaylistAccount('wy').version,version)
})

test('B09 startup/manual/profile-trigger requests share real in-flight renewal, including cloud rotation',async()=>{
  let enter,release
  const entered=new Promise(resolve=>enter=resolve),hold=new Promise(resolve=>release=resolve)
  const f=fixture({preflight:async({transition,context,set})=>{
    transition.commit(cloud,true,()=>set(cloud));enter();await hold;return context
  }})
  const first=f.sdk.refreshLoginToken(old,true)
  await entered
  const second=f.sdk.refreshLoginToken(cloud,true)
  const profile=f.sdk.getUserInfo(cloud)
  await profile
  release()
  await Promise.all([first,second])
  assert.equal(f.state.preflights.length,1)
  assert.deepEqual(f.state.requests,[cloud])
  assert.equal(f.state.writes.length,1)
})

test('B08 hourly task reads current Cookie after synced replacement, retains one timer', async()=>{
  const f=fixture({auto:false,renew:()=>({code:200,musicU:'',csrf:''})})
  await f.sdk.refreshLoginToken(old,true)
  assert.equal(f.state.timers.length,1)
  assert.equal(f.state.timers[0].ms,3600000)
  f.session.applyWyPlaylistSessionRotation(f.session.capturePlaylistAccount('wy'),cloud,()=>f.set(cloud))
  f.advance(3600000)
  f.state.timers[0].fn()
  await wait()
  assert.deepEqual(f.state.requests,[old,cloud])
  assert.equal(f.state.timers.length,1)
  assert.equal(f.state.preflights.length,0)
})

test('B11/B12 after renewal request starts, account switch or logout discards returned key',async()=>{
  for(const replacement of [cookie('different'),'']){
    let release
    const f=fixture({renew:()=>new Promise(resolve=>release=resolve)})
    const task=f.sdk.refreshLoginToken(old,true)
    while(!release)await wait()
    f.set(replacement)
    release({code:200,musicU:'next',csrf:'fixture'})
    assert.equal((await task).reason,'stale')
    assert.equal(f.settings['common.wy_cookie'],replacement)
    assert.deepEqual(f.state.writes,[])
    assert.deepEqual(f.state.published,[])
  }
})

test('B15 cloud preflight fails, local renewal remains available; target replacement cannot write old context',async()=>{
  const failed=fixture({preflight:()=>{throw Error('offline')}})
  assert.equal((await failed.sdk.refreshLoginToken(old,true)).success,true)
  assert.deepEqual(failed.state.requests,[old])
  const changed=fixture({renew:()=>{changed.state.target=false;return {code:200,musicU:'next',csrf:'fixture'}}})
  assert.equal((await changed.sdk.refreshLoginToken(old,true)).success,true)
  assert.equal(changed.settings['common.wy_cookie'],next)
  assert.deepEqual(changed.state.published,[])
})

test('B10 isolated WebDAV profile does not renew; conflict pauses current platform',async()=>{
  const f=fixture({preflight:({context})=>({...context,conflict:true})})
  await f.sdk.getUserInfo(old,true).catch(()=>{})
  assert.equal(f.state.requests.length,0)
  assert.equal((await f.sdk.refreshLoginToken(old,true)).reason,'conflict')
  assert.equal(f.state.requests.length,0)
})
