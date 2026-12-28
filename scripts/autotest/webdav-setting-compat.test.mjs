import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createRequire } from 'node:module'
const require=createRequire(import.meta.url)
const ts=require('typescript')
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8')
const evaluate=(path,mocks={},globals={})=>{
  const {outputText,diagnostics}=ts.transpileModule(read(path),{fileName:path,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}})
  assert.deepEqual(diagnostics,[])
  const module={exports:{}}
  new Function('require','module','exports','global',outputText)(id=>{
    assert.ok(Object.hasOwn(mocks,id),id); return mocks[id]
  },module,module.exports,globals)
  return module.exports
}
const constants=evaluate('src/config/constant.ts')
const profiles=evaluate('src/core/playDetailProfile.ts')
const bg=evaluate('src/core/bgTune.ts',{'@/utils/color':evaluate('src/utils/color.ts')})
const defaults=evaluate('src/config/defaultSetting.ts',{'./constant':constants,'@/core/playDetailProfile':profiles,'@/core/bgTune':bg})
const compareVer=(left,right)=>{
  const l=left.split('.').map(Number),r=right.split('.').map(Number)
  for(let i=0;i<Math.max(l.length,r.length);i++){const diff=(l[i]??0)-(r[i]??0);if(diff)return Math.sign(diff)}
  return 0
}
const key=constants.storageDataPrefix.setting
const harness=async (disk, sourceBackup)=>{
  const storage={getData:async id=>structuredClone(disk.get(id)??null),saveData:async(id,value)=>disk.set(id,structuredClone(value)),removeData:async id=>disk.delete(id)}
  const state=evaluate('src/store/setting/state.ts',{'@/config/defaultSetting':defaults})
  const config=evaluate('src/config/setting.ts',{
    '@/config/constant':constants,'@/config/defaultSetting':defaults,'@/plugins/storage':storage,'@/core/bgTune':bg,
    './migrateSetting':evaluate('src/config/migrateSetting.ts',{'@/utils':{compareVer}}),'@/store/setting/state':state,
    './migrate':{},'@/utils/tools':{},'@/utils':{compareVer},'@/utils/cookie':evaluate('src/utils/cookie.ts'),
  })
  const changes=[]
  const {default:action}=evaluate('src/store/setting/action.ts',{
    'react-native':{AppState:{addEventListener(){}}},'@/config/setting':config,'./state':state,
    '@/config/constant':constants,'@/plugins/storage':storage,'@/utils/log':{log:{error(){}}},
  },{state_event:{configUpdated:(...args)=>changes.push(args)}})
  action.initSetting((await config.initSetting()).setting)
  const sourceRestores=[]
  const helpers=evaluate('src/core/sync/syncHelpers.ts',{
    '@/core/list':{},'@/store/list/state':{},'@/store/setting/state':state,'@/config/defaultSetting':defaults,
    '@/config/constant':constants,'@/utils/data':{},'@/core/player/playStatsStore':{},'@/utils/data/download':{},'@/store/download/state':{},
    '@/core/oneDrive/auth':{},'@/core/common':{updateSetting:action.updateSetting},'@/core/playDetailProfile':profiles,
    '@/core/userApi':{
      getUserApiBackupSnapshot:async()=>sourceBackup,
      overwriteUserApis:async data=>sourceRestores.push({data,settings:structuredClone(state.default.setting)}),
    },'@/plugins/storage':storage,'@/utils/fs':{},'@/utils/nativeModules/musicRecognition':{getRecognitionSource:async()=>undefined},
    './playHistoryCompat':{},'./listBackupCompat':{},
  })
  return {state:state.default,action,helpers,changes,sourceRestores}
}
const AST=path=>ts.createSourceFile(path,read(path),ts.ScriptTarget.Latest,true)
const find=(node,predicate)=>{
  if(predicate(node))return node
  let found
  node.forEachChild(child=>{if(!found)found=find(child,predicate)})
  return found
}
test('AppSetting and runtime defaults have exactly the same keys',()=>{
  const types=find(AST('src/types/app_setting.d.ts'),n=>ts.isInterfaceDeclaration(n)&&n.name.text==='AppSetting').members
  assert.deepEqual(types.map(member=>member.name.text).sort(),Object.keys(defaults.default).sort())
})
test('actual startup, action persistence, backup restore and projected WebDAV data retain valid values without reviving removed settings',async()=>{
  const obsolete='common.alwaysKeepStatusbarHeight'
  const disk=new Map([[key,{version:'2.12',[obsolete]:true,'home.hiddenOnlinePlatforms':['tx','wy'],
    'online.platformVisibility':{tx:{home:true,search:false},wy:{songlist:false}},
    'list.isClickPlayList':false,'sync.webdav.autoSyncFrequency':'off','sync.webdav.syncSettings':true,
  }]])
  let f=await harness(disk)
  const current=()=>f.state.setting
  assert.equal(current()[obsolete],undefined)
  assert.equal(disk.get(key)[obsolete],undefined)
  assert.deepEqual(current()['online.platformVisibility'],{tx:{home:true,search:false},wy:{songlist:false,home:false}})
  for(const field of ['list.isClickPlaylistAdd','list.isClickLeaderboardAdd','list.isClickSearchAdd'])assert.equal(current()[field],false)
  assert.equal(current()['sync.webdav.autoSync'],false)
  assert.equal(current()['sync.webdav.syncUserApis'],true)
  const tune={...bg.cloneOriginalTune(),blur:31}
  const values={
    'common.xiaomusic_did':'test-speaker','player.debugLyricOverlay':true,'playDetail.bgTuneRev':bg.BG_TUNE_REV,
    'playDetail.bgTune':tune,'common.customAppIconPath':'local/icon.png','common.customAppIconTransform':'test-transform',
    'common.langId':null,'common.autoHidePlayBar':false,'player.volume':0,
    'localRec.dailyCache':{date:'2026-12-26',ids:['song-ok'],salt:0},'common.localMusic.scanFolders':['local'],
    'localRec.artistWeights':{artist:3},'common.wy_cookie':'MUSIC_U=A; MUSIC_U=B',
    [obsolete]:true,
  }
  f.action.updateSetting(values)
  await f.action.flushSetting(true)
  for(let i=0;i<2;i++){
    f=await harness(disk)
    for(const [field,value] of Object.entries(values)) {
      if(field===obsolete||field==='common.wy_cookie'||field==='playDetail.bgTune')continue
      assert.deepEqual(current()[field],value,field)
    }
    assert.equal(current()['playDetail.bgTune'].blur,31)
    assert.equal(current()['common.wy_cookie'],'MUSIC_U=B')
    assert.equal(current()[obsolete],undefined)
  }
  await f.helpers.restoreBackupData({settings:{'home.hiddenOnlinePlatforms':['kg','tx'],
    'online.platformVisibility':{tx:{home:true},kg:{search:false}},
    'common.customAppIconTransform':'restored', 'player.startupAutoPlay':false,[obsolete]:true}},
    {settings:true})
  await f.action.flushSetting(true)
  assert.deepEqual(current()['online.platformVisibility'],{tx:{home:true},kg:{home:false,search:false}})
  assert.equal(current()['common.customAppIconTransform'],'restored')
  assert.equal(current()[obsolete],undefined)
  const projection=f.helpers.projectWebDAVOrdinaryData('settings',{settings:{
    'player.startupAutoPlay':true,'player.isEnableAudioPreload':true,[obsolete]:true,'common.customAppIconTransform':'wrong-device',
    'common.xiaomusic_did':'wrong-device','player.debugLyricOverlay':false,'playDetail.bgTuneRev':99,
  }})
  assert.deepEqual(projection.settings,{'player.isEnableAudioPreload':true})
  f.action.updateSetting(projection.settings,'webdav')
  await f.action.flushSetting(true)
  f=await harness(disk)
  assert.equal(current()['player.startupAutoPlay'],false)
  assert.equal(current()['player.isEnableAudioPreload'],true)
  assert.equal(current()['common.xiaomusic_did'],'test-speaker')
  assert.equal(current()['common.customAppIconTransform'],'restored')
  assert.equal(current()['playDetail.bgTune'].blur,31)
  assert.equal(current()[obsolete],undefined)
  f.action.updateSetting({'localRec.dailyCache':null})
  await f.action.flushSetting(true)
  f=await harness(disk)
  assert.equal(current()['localRec.dailyCache'],null)
})


test('local backup restores source selection only together with selected source data', async()=>{
  const keys=['common.apiSource','common.apiSourceMode','common.apiSourceBySource']
  const local={'common.apiSource':'user_api_a','common.apiSourceMode':'platform',
    'common.apiSourceBySource':{tx:'user_api_a',wy:'user_api_a'}}
  const remote={'common.apiSource':'user_api_b','common.apiSourceMode':'global',
    'common.apiSourceBySource':{tx:'user_api_b'}}
  const empty={'common.apiSource':'','common.apiSourceMode':'global','common.apiSourceBySource':{}}
  const sources={list:[{id:'user_api_b',name:'B'}],scripts:{user_api_b:'fixture script'}}
  const pick=(settings)=>Object.fromEntries(keys.map(k=>[k,settings[k]]))
  const donor=await harness(new Map(),sources)
  donor.action.updateSetting({...remote,'player.volume':0.2})
  const settingsOnly=await donor.helpers.getAllDataForSync({settings:true,userApis:false})
  const all=await donor.helpers.getAllDataForSync({settings:true,userApis:true})
  assert.equal(settingsOnly.userApis,undefined)
  assert.deepEqual(pick(all.settings),remote)
  assert.deepEqual(all.userApis,sources)
  for(const [backup,selection,expected,restores] of [
    [all,{settings:true,userApis:false},local,0],
    [{...settingsOnly,settings:{...settingsOnly.settings,...empty}},{settings:true,userApis:false},local,0],
    [settingsOnly,{settings:true,userApis:true},local,0],
    [all,{settings:false,userApis:true},local,1],
    [all,{settings:true,userApis:true},remote,1],
  ]){
    const receiver=await harness(new Map())
    receiver.action.updateSetting({...local,'player.volume':0.8})
    await receiver.helpers.restoreBackupData(backup,selection)
    assert.deepEqual(pick(receiver.state.setting),expected)
    assert.equal(receiver.state.setting['player.volume'],selection.settings?0.2:0.8)
    assert.equal(receiver.sourceRestores.length,restores)
    if(restores){
      assert.deepEqual(receiver.sourceRestores[0].data,sources)
      assert.deepEqual(pick(receiver.sourceRestores[0].settings),expected)
    }
  }
})

test('device-local playback rate survives cold startup and local backup without adding default ignores', async () => {
  const disk=new Map()
  const fresh=await harness(disk)
  assert.deepEqual(fresh.state.setting['sync.webdav.ignoredSettings'],[])
  const localProfiles=profiles.createDefaultPlayDetailProfiles()
  localProfiles.v2_portrait.playbackRate=1.65
  fresh.action.updateSetting({'player.playbackRate':1.65,'playDetail.profiles':localProfiles})
  await fresh.action.flushSetting(true)
  const restarted=await harness(disk)
  assert.equal(restarted.state.setting['player.playbackRate'],1.65)
  assert.equal(restarted.state.setting['playDetail.profiles'].v2_portrait.playbackRate,1.65)
  assert.deepEqual(restarted.state.setting['sync.webdav.ignoredSettings'],[])
  const data=await restarted.helpers.getAllDataForSync({settings:true})
  assert.equal(data.settings['player.playbackRate'],1.65)
  assert.equal(data.settings['playDetail.profiles'].v2_portrait.playbackRate,1.65)
})
