import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const ts = require('typescript')
const CryptoJS = require('crypto-js')

const compiled = new Map()
const load = (path, modules = {}) => {
  if (!compiled.has(path)) {
    const result = ts.transpileModule(readFileSync(new URL('../../' + path, import.meta.url), 'utf8'), {
      fileName: path, reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    })
    assert.deepEqual(result.diagnostics, [])
    compiled.set(path, result.outputText)
  }
  modules = { '@/core/webdavMusic/logger': { webDAVSyncLog: { info() {}, warn() {}, error() {} } }, ...modules }
  const module = { exports: {} }
  new Function('require', 'module', 'exports', compiled.get(path))(id => {
    assert.ok(id in modules, id)
    return modules[id]
  }, module, module.exports)
  return module.exports
}

const root = '/deviceA/files'
const quality = 'player.playQuality'
const ordinaryNumber = 'playStats.minListenSeconds'
const fontSize = 'playDetail.vertical.style.lrcFontSize'
const bg = 'theme.customBgPicPath'
const file = (path, content) => ({ path, data: Buffer.from(content).toString('base64') })
const state = () => ({
  [quality]: '320k', [ordinaryNumber]: 250, [fontSize]: 250,
  'common.localMusic.scanFolders': ['/local'], 'common.localMusic.blockFolders': ['/skip'],
  'common.localMusic.onlyScanFolders': true, 'download.path': '/downloads',
  'common.tx_cookie': 'local-placeholder', 'common.apiSource': 'source-a',
  'sync.webdav.autoSync': false, 'my_page.localUserAvatar': 'avatar',
  'localRec.favorites': ['local-song'], 'localRec.dislikes': ['another-local-song'],
  'localRec.dailyCache': { date: 'today', ids: ['local-song'], salt: 0 },
  'localRec.strength': 1, 'localRec.artistWeights': { Alice: 2 },
  'common.isAutoTheme': false, 'common.isDarkTheme': false, 'theme.picOpacity': 90,
  'theme.id': 'editorial', 'theme.dynamicBg': true, 'theme.dynamicBgGlobal': false,
  'theme.fontShadow': false, 'theme.isLandscapeStretch': false,
  'theme.bottomPlayerBgOpacity': 95, 'theme.bottomPlayerBgRadius': 16, 'theme.searchTipOpacity': 70,
  [bg]: '',
})
const theme = (primary = '#fff', font = 'file://' + root + '/fonts/test.ttf') => ({
  id: 'custom-a', name: 'Custom A', isCustom: true, isDark: false,
  config: { themeColors: { 'c-primary': primary }, extInfo: {
    'c-app-background': '#fff', 'c-main-background': '#fff', 'font-family': font,
    'bg-image': 'file://' + root + '/theme_images/cover.jpg',
  } },
})

const zip = load('src/theme/themes/zipUtils.ts')
const format = load('src/core/sync/webdavBackupFormat.ts', { '@/theme/themes/zipUtils': zip })
const fixture = ({ actualProfiles = false } = {}) => {
  const settings = state()
  const profileModule = load('src/core/playDetailProfile.ts')
  const defaults = load('src/config/defaultSetting.ts', {
    './constant': { SIDEBAR_NAV_IDS: [] }, '@/core/playDetailProfile': profileModule,
    '@/core/bgTune': { BG_TUNE_REV: 1, cloneOriginalTune: () => ({}) },
  }).default
  const profile = actualProfiles ? profileModule : undefined
  if (profile) {
    settings['playDetail.style.newUI'] = 'v2'
    settings['player.playbackRate'] = 1
    settings['playDetail.profiles'] = profile.createDefaultPlayDetailProfiles()
    settings['playDetail.isShowQuality'] = true
  }
  const files = new Map()
  const storage = new Map()
  const remote = new Map()
  const calls = []
  const writes = []
  const restoredFiles = []
  const resourceReads = []
  const responseBytes = []
  const requestBytes = []
  let revision = 0, current = true, legacy, legacyReads = 0, flushFailure, onWrite, failFile
  let refreshes = 0, flushCount = 0, archiveParses = 0, themeReplacements = 0
  const instrumentedFormat = load('src/core/sync/webdavBackupFormat.ts', {
    '@/theme/themes/zipUtils': { ...zip, parseZip: (...args) => { archiveParses++; return zip.parseZip(...args) } },
  })
  const storageApi = {
    getData: async key => storage.get(key) ?? null,
    saveData: async (key, value) => { storage.set(key, JSON.parse(JSON.stringify(value))) },
  }
  const updateRawSetting = (patch, origin) => {
    Object.assign(settings, patch)
    if (origin !== 'webdav') revision++
  }
  const settingActions = { updateSetting: updateRawSetting, flushSetting: async strict => {
    assert.equal(strict, true)
    flushCount++
    if (flushFailure === true || flushFailure === flushCount) throw Error('simulated settings persistence failure')
  } }
  let viewport = {width:390,height:800}
  const updateSetting = profile ? load('src/core/common.ts', {
    'react-native': { Dimensions: { get: () => viewport } }, './desktopLyric': {}, '@/utils/nativeModules/utils': { setStartupThemeMode() {} },
    '@/utils/nativeModules/musicWidget': {}, '@/plugins/player/utils': {}, '@/config/setting': {},
    '@/core/bgTune': {}, '@/lang/i18n': {}, '@/store/setting/action': settingActions, '@/store/common/action': {},
    '@/store/common/state': {}, '@/store/setting/state': { setting: settings }, '@/config/constant': {},
    '@/utils/data': {}, '@/utils/nativeModules/lyricDesktop': {}, '@/utils/log': {},
    '@/core/playDetailProfile': profile,
  }).updateSetting : updateRawSetting
  const transport = {
    readSharedFile: async (path, options) => {
      calls.push(['GET', path, options?.refresh ?? false])
      const body = remote.get(path)
      if (body !== undefined) responseBytes.push(path.endsWith('.zip') ? Buffer.from(body,'base64').length : Buffer.byteLength(body))
      return body === undefined ? { kind: 'missing' } : { kind: 'present', body, etag: body }
    },
    writeSharedFile: async (path, body, before, guard, allowUnconditional) => {
      if (!await guard()) return { kind: 'precondition_failed' }
      calls.push(['PUT', path, !!allowUnconditional])
      requestBytes.push(path.endsWith('.zip') ? Buffer.from(body,'base64').length : Buffer.byteLength(body))
      const currentBody = remote.get(path)
      if ((before.kind === 'missing' ? undefined : before.body) !== currentBody) return { kind: 'precondition_failed' }
      if (onWrite) {
        const outcome = await onWrite(path, body)
        if (outcome === 'precondition_failed') return { kind: outcome }
      }
      remote.set(path, body)
      writes.push(path)
      return { kind: 'written', current: { kind: 'present', body, etag: body } }
    },
  }
  const shared = load('src/core/sync/webdavSharedState.ts', {
    'crypto-js': CryptoJS, '@/plugins/storage': storageApi, '@/utils/webdav': transport,
  })
  const fs = {
    privateStorageDirectoryPath: root,
    existsFile: async path => files.has(path) || [...files.keys()].some(key => key.startsWith(path + '/')),
    mkdir: async () => {},
    readDir: async path => {
      const entries = new Map()
      for (const key of files.keys()) {
        if (!key.startsWith(path + '/')) continue
        const [name, ...rest] = key.slice(path.length + 1).split('/')
        entries.set(name, { name, path: path + '/' + name, isDirectory: rest.length > 0, isFile: rest.length === 0 })
      }
      return [...entries.values()]
    },
    readFileAsBase64: async path => { resourceReads.push(path); return files.get(path) },
    writeFile: async (path, data) => {
      if (failFile === path) throw Error('simulated write failure')
      restoredFiles.push(path); files.set(path, data)
    },
  }
  const helpers = load('src/core/sync/syncHelpers.ts', {
    '@/core/list': {}, '@/store/list/state': {}, '@/store/setting/state': { setting: settings },
    '@/config/defaultSetting': { __esModule: true, default: defaults },
    '@/config/constant': { LIST_IDS: {}, storageDataPrefix: {} }, '@/utils/data': {},
    '@/core/player/playStatsStore': {}, '@/utils/data/download': {}, '@/store/download/state': {},
    '@/core/oneDrive/auth': {}, '@/core/common': { updateSetting }, '@/core/playDetailProfile': profileModule, '@/core/userApi': { getUserApiBackupSnapshot: async () => undefined },
    '@/plugins/storage': storageApi, '@/utils/fs': fs, '@/utils/nativeModules/musicRecognition': { getRecognitionSource: async () => undefined },
    './playHistoryCompat': {}, './listBackupCompat': {},
    '@/theme/themes': {
      replaceSyncedThemes: async (themes, stillCurrent, restoreFiles) => {
        assert.ok(stillCurrent())
        if (restoreFiles) await restoreFiles()
        if (themes !== undefined) { themeReplacements++; await storageApi.saveData('@theme', themes) }
      },
      getTheme: async () => (storage.get('@theme') ?? [])[0],
    },
    '@/core/theme': { applyTheme: async () => { refreshes++ } },
  })
  const sync = load('src/core/sync/webdavOrdinarySync.ts', {
    '@/core/common': { updateSetting }, '@/core/playDetailProfile': profileModule,
    '@/store/setting/action': settingActions,
    './syncHelpers': helpers, './webdavBackupFormat': instrumentedFormat, './webdavSharedState': shared,
  })
  let folder = '/LX/'
  const path = domain => folder + domain + (domain === 'settings' ? '.json' : '.zip')
  const target = domain => ({ key: path(domain), path: path(domain) })
  const run = (domain, mode = 'sync', choices = {}) => sync.syncOrdinary({
    domain, mode, choices, target: target(domain), getRevision: () => revision, isCurrent: () => current,
    readLegacyBackup: async () => { legacyReads++; return legacy },
  })
  const putSettings = (data, extras = {}) => remote.set(path('settings'), JSON.stringify({ version: '2', lastModified: 1, data, ...extras }))
  const getSettings = () => JSON.parse(remote.get(path('settings')))
  const putResource = (domain, data, time = 1, previous) => remote.set(path(domain),
    format.createWebDAVResourceZip(domain, data, time, key => helpers.webdavSettingDomain(key) === domain, previous))
  const record = domain => shared.getRecord(target(domain))
  return { settings, files, storage, remote, calls, writes, profile: profileModule, restoredFiles, helpers, shared, run, path, target,
    putSettings, getSettings, putResource, record, updateSetting, setLandscape(value) { viewport = value ? {width:800,height:390} : {width:390,height:800} }, setFolder(value) { folder = value },
    setLegacy(data) { legacy = data }, get legacyReads() { return legacyReads },
    setCurrent(value) { current = value }, onWrite(fn) { onWrite = fn },
    failFlush(value) { flushFailure = value === 'next-apply' ? flushCount + 2 : value }, failFile(value) { failFile = value },
    get refreshes() { return refreshes }, get archiveParses() { return archiveParses },
    get themeReplacements() { return themeReplacements }, resourceReads, responseBytes, requestBytes,
  }
}

test('W06: settings ownership excludes credentials, source, account paths, local recommendation state, theme and images', async () => {
  const f = fixture()
  await f.run('settings', 'upload')
  const uploaded = f.getSettings().data
  assert.deepEqual(uploaded, {
    [quality]: '320k', [ordinaryNumber]: 250, 'localRec.strength': 1, 'localRec.artistWeights': { Alice: 2 },
  })
  f.putSettings({ ...uploaded, 'common.localMusic.scanFolders': ['/remote'], 'common.localMusic.onlyScanFolders': false,
    'download.path': '/remote', 'common.tx_cookie': 'other', 'common.apiSource': 'source-b',
    'localRec.favorites': ['foreign-song'], 'localRec.dislikes': ['foreign-song'],
    'localRec.dailyCache': null, 'common.isAutoTheme': true, [bg]: '/remote/backgrounds/wrong.jpg', [ordinaryNumber]: 290,
  })
  await f.run('settings', 'download')
  assert.equal(f.settings[ordinaryNumber], 290)
  assert.deepEqual(f.settings['common.localMusic.scanFolders'], ['/local'])
  assert.equal(f.settings['download.path'], '/downloads')
  assert.equal(f.settings['common.tx_cookie'], 'local-placeholder')
  assert.equal(f.settings['common.apiSource'], 'source-a')
  assert.deepEqual(f.settings['localRec.favorites'], ['local-song'])
  assert.deepEqual(f.settings['localRec.dislikes'], ['another-local-song'])
  assert.deepEqual(f.settings['localRec.dailyCache'].ids, ['local-song'])
  assert.equal(f.settings['common.isAutoTheme'], false)
  assert.equal(f.settings[bg], '')
})
test('settings upload preserves mixed legacy sources, Cookie fields, unknown settings and envelope fields', async () => {
  const f = fixture()
  const sources = { list: [], scripts: {} }
  f.putSettings({ settings: { [ordinaryNumber]: 100, 'other.unknown': 'preserve' }, userApis: sources,
    cookies: { example: 'placeholder' }, extension: true }, { extra: [1] })
  await f.run('settings', 'upload')
  const cloud = f.getSettings()
  assert.deepEqual(cloud.data.userApis, sources)
  assert.deepEqual(cloud.data.cookies, { example: 'placeholder' })
  assert.equal(cloud.data.extension, true)
  assert.deepEqual(cloud.extra, [1])
  assert.equal(cloud.data.settings['other.unknown'], 'preserve')
  assert.equal(cloud.data.settings[ordinaryNumber], 100)
  assert.equal(cloud.data[ordinaryNumber], 250)
  assert.equal(f.calls.find(call => call[0] === 'PUT')[2], true)
})
test('W05: independent setting edits merge once and only a same-key conflict is surfaced', async () => {
  const f = fixture()
  await f.run('settings')
  f.putSettings({ ...f.getSettings().data, [ordinaryNumber]: 300 })
  f.updateSetting({ [quality]: 'flac' })
  assert.deepEqual(await f.run('settings'), [])
  assert.equal(f.settings[ordinaryNumber], 300)
  assert.equal(f.getSettings().data[quality], 'flac')
  f.putSettings({ ...f.getSettings().data, [ordinaryNumber]: 400 })
  f.updateSetting({ [ordinaryNumber]: 350, [quality]: '128k' })
  const rows = await f.run('settings')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 'settings:' + ordinaryNumber)
  assert.equal(f.getSettings().data[quality], '128k')
  assert.equal(f.settings[ordinaryNumber], 350)
  assert.deepEqual((await f.record('settings')).conflicts, rows)
  assert.deepEqual(await f.run('settings', 'resolve', { [rows[0].id]: 'remote' }), [])
  assert.equal(f.settings[ordinaryNumber], 400)
  const count = f.writes.length
  await f.run('settings')
  assert.equal(f.writes.length, count)
  assert.equal((await f.record('settings')).conflicts, undefined)
})
test('settings resolve only selected rows while preserving both versions and the pending comparison', async () => {
  const f = fixture()
  await f.run('settings')
  const prior = (await f.record('settings')).mapping[ordinaryNumber]
  f.updateSetting({ [quality]: 'flac', [ordinaryNumber]: 350 })
  f.putSettings({ ...f.getSettings().data, [quality]: '128k', [ordinaryNumber]: 400 })
  const rows = await f.run('settings')
  assert.deepEqual(new Set(rows.map(row => row.id)), new Set([settingId(quality), settingId(ordinaryNumber)]))
  const writes = f.writes.length
  const remaining = await f.run('settings', 'resolve', { [settingId(quality)]: 'local' })
  assert.deepEqual(remaining.map(row => row.id), [settingId(ordinaryNumber)])
  assert.equal(f.writes.length, writes + 1)
  assert.equal(f.getSettings().data[quality], 'flac')
  assert.equal(f.getSettings().data[ordinaryNumber], 400)
  assert.equal(f.settings[ordinaryNumber], 350)
  assert.deepEqual((await f.record('settings')).mapping[ordinaryNumber], prior)
  assert.deepEqual((await f.record('settings')).conflicts, remaining)
  assert.deepEqual(await f.run('settings'), remaining)
  assert.equal(f.writes.length, writes + 1)
  assert.deepEqual(await f.run('settings', 'resolve', { [settingId(ordinaryNumber)]: 'remote' }), [])
  assert.equal(f.settings[ordinaryNumber], 400)
  assert.equal(f.writes.length, writes + 1)
})

test('W03: a stale settings choice cannot overwrite changed content; unrelated data does not reset it', async () => {
  const f = fixture()
  f.putSettings({ [ordinaryNumber]: 300 })
  const rows = await f.run('settings')
  assert.equal(rows.length, 1)
  f.putSettings({ ...f.getSettings().data, [ordinaryNumber]: 380 })
  await assert.rejects(f.run('settings', 'resolve', { [rows[0].id]: 'local' }), /同步内容已变化/)
  assert.equal(f.getSettings().data[ordinaryNumber], 380)
  f.updateSetting({ [bg]: 'file://' + root + '/backgrounds/other.jpg' })
  const pending = (await f.record('settings')).conflicts[0]
  assert.deepEqual(await f.run('settings', 'resolve', { [pending.id]: 'remote' }), [])
  assert.equal(f.settings[ordinaryNumber], 380)
})
test('W01: missing, malformed and valid empty selected files do not all report success', async () => {
  const f = fixture()
  for (const domain of ['settings', 'themes', 'images']) {
    await assert.rejects(f.run(domain, 'download'), /未找到对应备份/)
    f.remote.set(f.path(domain), 'damaged')
    await assert.rejects(f.run(domain, 'download'))
    f.remote.delete(f.path(domain))
  }
  f.putSettings({ settings: null })
  assert.deepEqual(await f.run('settings', 'download'),[])
  f.putSettings({ userApis: {} })
  assert.deepEqual(await f.run('settings', 'download'),[])
  f.putSettings({ [ordinaryNumber]: { invalid: true } })
  await assert.rejects(f.run('settings', 'download'), /格式无效/)
  f.putSettings({})
  await f.run('settings', 'download')
  assert.equal(f.settings[ordinaryNumber], 250)
  f.putResource('images', { privateFiles: [] })
  await f.run('images', 'download')
  assert.equal(f.settings[bg], '')
})
test('W07: themes and images package and restore only their own fields; normalize resource references', async () => {
  const f = fixture()
  const font = file('fonts/test.ttf', 'font')
  const cover = file('theme_images/cover.jpg', 'cover')
  const background = file('backgrounds/bg.jpg', 'background')
  f.files.set(root + '/' + font.path, font.data)
  f.files.set(root + '/' + cover.path, cover.data)
  f.files.set(root + '/' + background.path, background.data)
  f.storage.set('@theme', [theme()])
  f.updateSetting({ [bg]: 'file://' + root + '/' + background.path })
  await f.run('themes', 'upload')
  await f.run('images', 'upload')
  const t = format.parseWebDAVZipFile('themes.zip', f.remote.get(f.path('themes'))).data
  const images = format.parseWebDAVZipFile('images.zip', f.remote.get(f.path('images'))).data
  assert.equal(t.settings[bg], undefined)
  assert.equal(t.settings['common.isAutoTheme'], false)
  assert.equal(t.settings['theme.picOpacity'], 90)
  assert.equal(t.themesData[0].config.extInfo['font-family'], 'test.ttf')
  assert.equal(t.themesData[0].config.extInfo['bg-image'], 'cover.jpg')
  assert.deepEqual(t.privateFiles, [font])
  assert.deepEqual(images.settings, { [bg]: background.path })
  assert.deepEqual(images.privateFiles, [background, cover])
  f.putResource('themes', { settings: { 'common.isAutoTheme': true, 'theme.picOpacity': 50, [bg]: '' }, privateFiles: [font], themesData: [theme('#aaa')] })
  await f.run('themes', 'download')
  assert.equal(f.settings['common.isAutoTheme'], true)
  assert.equal(f.settings['theme.picOpacity'], 50)
  assert.equal(f.settings[bg], 'file://' + root + '/' + background.path)
  f.putResource('images', { settings: { [bg]: 'file:///deviceB/files/backgrounds/new.jpg', 'theme.picOpacity': 5 },
    privateFiles: [file('backgrounds/new.jpg', 'new')] })
  await f.run('images', 'download')
  assert.equal(f.settings[bg], 'file://' + root + '/backgrounds/new.jpg')
  assert.equal(f.settings['theme.picOpacity'], 50)
  f.putResource('images', { settings: { [bg]: 'backgrounds/missing.jpg' }, privateFiles: [] })
  await f.run('images', 'download')
  assert.equal(f.settings[bg], 'file://' + root + '/backgrounds/new.jpg')
  assert.ok(f.files.has(root + '/' + background.path))
  const count = f.writes.length
  await f.run('images')
  assert.equal(f.writes.length, count)
  const actual = await f.record('images')
  assert.notEqual(actual.local, actual.remote)
})
test('resource collection preserves raw references; projection excludes a missing local background', async () => {
  const f = fixture()
  const original = theme()
  f.storage.set('@theme', [original])
  const absent = 'file://' + root + '/backgrounds/missing.jpg'
  f.updateSetting({ [bg]: absent })
  const raw = await f.helpers.getAllDataForSync({ themes: true, images: true }, true)
  assert.equal(raw.themesData[0].config.extInfo['font-family'], original.config.extInfo['font-family'])
  assert.equal(raw.settings[bg], absent)
  await f.run('themes', 'upload')
  await f.run('images', 'upload')
  const t = format.parseWebDAVZipFile('themes.zip', f.remote.get(f.path('themes'))).data
  const i = format.parseWebDAVZipFile('images.zip', f.remote.get(f.path('images'))).data
  assert.equal(t.themesData[0].config.extInfo['font-family'], 'test.ttf')
  assert.equal(i.settings[bg], undefined)
  assert.equal(original.config.extInfo['font-family'], 'file://' + root + '/fonts/test.ttf')
  assert.equal(f.settings[bg], absent)
})
test('W08: same resource content despite archive time or ordering does not upload; unknown archive content survives', async () => {
  const f = fixture()
  f.files.set(root + '/backgrounds/a.jpg', file('backgrounds/a.jpg', 'a').data)
  f.files.set(root + '/backgrounds/b.jpg', file('backgrounds/b.jpg', 'b').data)
  await f.run('images')
  const previous = f.remote.get(f.path('images'))
  const parsed = format.parseWebDAVZipFile('images.zip', previous).data
  const reordered = zip.createZip([
    { name: 'manifest.json', data: JSON.stringify({ version:'3', lastModified:999, data: parsed.settings ? { settings: parsed.settings, extension: 1 } : {} }) },
    ...parsed.privateFiles.slice().reverse().map(entry => ({ name: entry.path, data: zip.base64ToUint8(entry.data) })),
    { name: 'other/resource.txt', data: 'keep' },
  ])
  f.remote.set(f.path('images'), reordered)
  const count = f.writes.length
  await f.run('images')
  assert.equal(f.writes.length, count)
  f.files.set(root + '/backgrounds/b.jpg', file('backgrounds/b.jpg', 'changed').data)
  await f.run('images')
  assert.equal(f.writes.length, count + 1)
  const archive = zip.parseZip(f.remote.get(f.path('images')), true)
  assert.equal(archive.find(entry => entry.name === 'other/resource.txt').dataStr, 'keep')
  assert.equal(JSON.parse(archive.find(entry => entry.name === 'manifest.json').dataStr).data.extension, 1)
})
test('resources: corruption/truncated ZIP and failed file restore leave the setting and baseline intact', async () => {
  const f = fixture()
  f.files.set(root + '/backgrounds/original.jpg', file('backgrounds/original.jpg', 'original').data)
  f.updateSetting({ [bg]: 'file://' + root + '/backgrounds/original.jpg' })
  await f.run('images')
  const before = await f.record('images')
  f.putResource('images', { settings: { [bg]: 'backgrounds/new.jpg' }, privateFiles: [file('backgrounds/new.jpg', 'new')] })
  const complete = f.remote.get(f.path('images'))
  const truncated = Buffer.from(complete, 'base64').subarray(0, -4).toString('base64')
  f.remote.set(f.path('images'), truncated)
  await assert.rejects(f.run('images', 'download'), /ZIP 损坏/)
  // Truncate is sufficient to exercise archive completeness; tamper local file content CRC separately.
  const corrupted = zip.createZip([{ name:'manifest.json', data:'{"data":{}}' }, {name:'backgrounds/data.jpg',data:'UNIQUEPAYLOAD'}])
  const bytes = Buffer.from(corrupted,'base64'); bytes[bytes.indexOf(Buffer.from('UNIQUEPAYLOAD'))] ^= 1
  f.remote.set(f.path('images'),bytes.toString('base64'))
  await assert.rejects(f.run('images','download'), /ZIP 损坏/)
  f.remote.set(f.path('images'), complete)
  f.failFile(root + '/backgrounds/new.jpg')
  await assert.rejects(f.run('images','download'), /write failure/)
  assert.equal(f.settings[bg], 'file://' + root + '/backgrounds/original.jpg')
  assert.deepEqual(await f.record('images'), before)
})
test('N03: missing canonical never reads backup.json, manual download fails, and known missing stays missing', async () => {
  const f = fixture()
  f.setLegacy({ settings: { [ordinaryNumber]: 290 } })
  await assert.rejects(f.run('settings', 'download'), /未找到对应备份/)
  assert.equal(f.settings[ordinaryNumber], 250)
  assert.equal(f.legacyReads, 0)
  await f.run('settings')
  assert.equal(f.legacyReads, 0)
  assert.equal(f.getSettings().data[ordinaryNumber], 250)
  f.remote.delete(f.path('settings'))
  await assert.rejects(f.run('settings'), /未找到对应备份/)
  assert.equal(f.settings[ordinaryNumber], 250)
  assert.equal(f.legacyReads, 0)
})

test('settings partial upload baseline survives local download-save failure; next round does not rewrite succeeded key', async () => {
  const f = fixture()
  await f.run('settings')
  f.putSettings({ ...f.getSettings().data, [ordinaryNumber]: 290 })
  f.updateSetting({ [quality]: 'flac' })
  f.failFlush('next-apply')
  await assert.rejects(f.run('settings'), /persistence failure/)
  assert.equal(f.getSettings().data[quality], 'flac')
  const writes = f.writes.length
  const record = await f.record('settings')
  assert.equal(record.mapping[quality].local, f.shared.digest('flac'))
  assert.equal(record.mapping[quality].remote, f.shared.digest('flac'))
  f.failFlush(false)
  await f.run('settings')
  assert.equal(f.writes.length, writes)
})
test('412 after conflict confirmation refreshes actual rows; never retries old content', async () => {
  const f = fixture()
  f.putSettings({ [ordinaryNumber]: 300 })
  const rows = await f.run('settings')
  f.onWrite(() => {
    f.putSettings({ ...f.getSettings().data, [ordinaryNumber]: 420 })
    return 'precondition_failed'
  })
  await assert.rejects(f.run('settings','resolve',{[rows[0].id]:'local'}), /云端已变化/)
  assert.equal(f.getSettings().data[ordinaryNumber], 420)
  assert.equal((await f.record('settings')).conflicts[0].remote, '420')
  assert.equal(f.settings[ordinaryNumber], 250)
})

test('WebDAV restores only profile data and applies portable values without overriding device settings', async () => {
  const f = fixture({ actualProfiles: true })
  activate(f,'v2',false)
  f.updateSetting({[fontSize]:310,'player.playbackRate':1.6})
  await f.run('settings','upload')
  const before=f.getSettings().data
  assert.equal(before[fontSize],undefined)
  assert.equal(before['player.playbackRate'],undefined)
  assert.equal(before['playDetail.isShowQuality'],undefined)
  const changed=structuredClone(before[profilesKey])
  changed.v2_portrait.lrcFontSize=190
  changed.v2_portrait.playbackRate=0.8
  changed.v2_portrait.coverRadius=32
  changed.v2_portrait.showQuality=false
  changed.v2_landscape.coverRadius=24
  f.putSettings({...before,[profilesKey]:changed,[fontSize]:190,'player.playbackRate':0.8,'playDetail.isShowQuality':true})
  assert.deepEqual(await f.run('settings'),[])
  assert.equal(f.settings[profilesKey].v2_portrait.lrcFontSize,310)
  assert.equal(f.settings[profilesKey].v2_portrait.playbackRate,1.6)
  assert.equal(f.settings[fontSize],310)
  assert.equal(f.settings['player.playbackRate'],1.6)
  assert.equal(f.settings['playDetail.style.coverRadius'],32)
  assert.equal(f.settings['playDetail.isShowQuality'],false)
  activate(f,'v2',false)
  assert.equal(f.settings[fontSize],310)
  assert.equal(f.settings['player.playbackRate'],1.6)
  f.setLandscape(true); activate(f,'v2',true)
  assert.equal(f.settings['playDetail.style.coverRadius'],24)
  const writes=f.writes.length
  assert.deepEqual(await f.run('settings'),[])
  assert.equal(f.writes.length,writes)
})

test('profile, player style and an ordinary setting can resolve independently; legacy shadows never conflict', async () => {
  const f=fixture({actualProfiles:true})
  activate(f,'v2',false)
  await f.run('settings','upload')
  f.updateSetting({'playDetail.style.coverRadius':26, [fontSize]:310,[quality]:'flac', 'playDetail.style.newUI':'v1'})
  const cloud=f.getSettings().data
  cloud[profilesKey].v2_portrait.coverRadius=31
  cloud[profilesKey].v2_portrait.lrcFontSize=190
  cloud[fontSize]=190
  cloud[quality]='128k'
  cloud['playDetail.style.newUI']='v3'
  f.putSettings(cloud)
  const rows=await f.run('settings')
  assert.deepEqual(new Set(rows.map(row=>row.id)),new Set([settingId(profilesKey),settingId(quality),settingId('playDetail.style.newUI')]))
  const rem=await f.run('settings','resolve',{[settingId(profilesKey)]:'remote'})
  assert.deepEqual(new Set(rem.map(row=>row.id)),new Set([settingId(quality),settingId('playDetail.style.newUI')]))
  assert.equal(f.settings[profilesKey].v2_portrait.lrcFontSize,310)
  assert.equal(f.settings[profilesKey].v2_portrait.coverRadius,31)
  assert.equal(f.settings['playDetail.style.newUI'],'v1')
  assert.equal(f.settings[quality],'flac')
  assert.equal(f.getSettings().data[fontSize],190)
  await f.run('settings','resolve',{[settingId('playDetail.style.newUI')]:'remote'})
  assert.equal(f.settings['playDetail.style.coverRadius'],31)
})

test('actual theme mutation registry queues local save and removal after cloud replacement; failure never changes cache', async () => {
  const original = global.app_event
  const events = []
  global.app_event = { webdavSyncChanged: domain => events.push(domain) }
  let disk = [theme()]
  const pending = []
  let blocked = true, fail = false
  const copy = value => JSON.parse(JSON.stringify(value))
  const named = id => ({ ...theme(), id, name: id })
  const api = load('src/theme/themes/index.ts', {
    '@/utils/data': {
      getUserTheme: async () => copy(disk),
      saveUserTheme: value => {
        const snapshot = copy(value)
        if (fail) return Promise.reject(Error('theme save failure'))
        if (!blocked) { disk = snapshot; return Promise.resolve() }
        return new Promise(resolve => pending.push(() => { disk = snapshot; resolve() }))
      },
    },
    '@/theme/themes/themes': [], '@/store/setting/state': { setting: {} }, '@/store/theme/state': {},
    '@/utils': { isUrl: () => false }, '@/utils/fs': { privateStorageDirectoryPath: root, unlink: async () => {} },
    './utils': { createThemeColors: () => ({}) }, './zipUtils': {}, '@/core/theme/font': { resolveLocalFontPath: () => '' },
    './images/china_ink.jpg': 1, './images/jqbg.jpg': 1, './images/landingMoon2.png': 1,
    './images/myzcbg.jpg': 1, './images/xnkl.png': 1,
  })
  const wait = async () => { while (!pending.length) await new Promise(resolve => setImmediate(resolve)) }
  try {
    await api.getAllThemes()
    const cloud = api.replaceSyncedThemes([named('B')], () => true)
    await wait()
    const local = api.saveTheme(named('X'))
    assert.equal(pending.length, 1)
    pending.shift()()
    await cloud
    await wait()
    pending.shift()()
    await local
    assert.deepEqual(disk.map(t => t.id), ['B', 'X'])
    assert.deepEqual((await api.getAllThemes()).userThemes.map(t => t.id), ['B', 'X'])
    const restore = api.replaceSyncedThemes([named('B'), named('X')], () => true)
    await wait()
    const remove = api.removeTheme('B')
    pending.shift()()
    await restore
    await wait()
    pending.shift()()
    await remove
    assert.deepEqual(disk.map(t => t.id), ['X'])
    blocked = false
    fail = true
    await assert.rejects(api.saveTheme(named('lost')), /failure/)
    fail = false
    await api.saveTheme(named('Y'))
    assert.deepEqual(disk.map(t => t.id), ['X', 'Y'])
    assert.deepEqual((await api.getAllThemes()).userThemes.map(t => t.id), ['X', 'Y'])
    assert.equal(events.filter(e => e === 'themes').length, 3)
    blocked = true
    const edit = api.saveTheme(named('Z'))
    await wait()
    const before = events.length
    let fileWrites = 0
    const staleCloud = api.replaceSyncedThemes([named('stale')], () => events.length === before, async () => {
      fileWrites++
    })
    pending.shift()()
    await edit
    await assert.rejects(staleCloud, /同步内容已变化/)
    assert.equal(fileWrites, 0)
    assert.deepEqual(disk.map(t => t.id), ['X','Y','Z'])
  } finally { global.app_event = original }
})

test('resource PUT success followed by local edit advances only the uploaded snapshot', async () => {
  const f = fixture()
  f.files.set(root + '/backgrounds/a.jpg', file('backgrounds/a.jpg','a').data)
  await f.run('images')
  f.files.set(root + '/backgrounds/b.jpg', file('backgrounds/b.jpg','b').data)
  f.onWrite(() => {
    f.files.set(root + '/backgrounds/c.jpg', file('backgrounds/c.jpg','c').data)
    f.updateSetting({ [bg]: 'file://' + root + '/backgrounds/c.jpg' })
  })
  await assert.rejects(f.run('images'), /同步内容已变化/)
  f.onWrite(undefined)
  assert.deepEqual(await f.run('images'), [])
  const cloud = format.parseWebDAVZipFile('images.zip', f.remote.get(f.path('images'))).data
  assert.deepEqual(cloud.privateFiles.map(x => x.path), ['backgrounds/a.jpg','backgrounds/b.jpg','backgrounds/c.jpg'])
  assert.equal(cloud.settings[bg], 'backgrounds/c.jpg')
})

test('same-name custom themes retain distinguishable selected theme IDs in conflict details', async () => {
  const f = fixture()
  const registry = ['a', 'b', 'c'].map((id, i) => ({
    ...theme(['#aaa', '#bbb', '#ccc'][i]), id: 'custom-' + id, name: 'Same theme',
  }))
  f.storage.set('@theme', registry)
  f.settings['theme.id'] = 'user_theme_custom-c'
  await f.run('themes', 'upload')
  const original = format.parseWebDAVZipFile('themes.zip', f.remote.get(f.path('themes'))).data
  f.updateSetting({ 'theme.id': 'user_theme_custom-b' })
  f.putResource('themes', { ...original, settings: { ...original.settings, 'theme.id': 'user_theme_custom-a' } })
  const rows = await f.run('themes')
  assert.equal(rows.length, 1)
  assert.match(rows[0].local.fields.find(({ key }) => key === 'theme.id').value, /Same theme \(user_theme_custom-b\)/)
  assert.match(rows[0].remote.fields.find(({ key }) => key === 'theme.id').value, /Same theme \(user_theme_custom-a\)/)
  await f.run('themes', 'resolve', { 'themes:pack': 'remote' })
  assert.equal(f.settings['theme.id'], 'user_theme_custom-a')
})

test('resource conflict summary reports a changed custom theme beyond the first five unchanged entries', async () => {
  const f = fixture()
  const registry = Array.from({ length: 7 }, (_, index) => ({ ...theme(), id: 'theme-' + index, name: 'Theme · ' + index }))
  f.storage.set('@theme', registry)
  await f.run('themes', 'upload')
  const original = format.parseWebDAVZipFile('themes.zip', f.remote.get(f.path('themes'))).data
  f.storage.set('@theme', registry.map((item, i) => i === 6 ? { ...item, config: { ...item.config, themeColors: { 'c-primary': '#aaa' } } } : item))
  f.putResource('themes', { ...original, themesData: original.themesData.map((item, i) => i === 6 ? { ...item, config: { ...item.config, themeColors: { 'c-primary': '#bbb' } } } : item) })
  const rows = await f.run('themes')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].local.kind, 'resources')
  assert.equal(rows[0].local.themeCount, 7)
  assert.match(rows[0].local.examples[0], /^Theme · 6 · [a-f0-9]{8}$/)
  assert.match(rows[0].remote.examples[0], /^Theme · 6 · [a-f0-9]{8}$/)
  assert.notEqual(rows[0].local.examples[0], rows[0].remote.examples[0])
  assert.equal(rows[0].local.examples.length, 1)
})

const themeOpacity = 'theme.bottomPlayerBgOpacity'
const themeRadius = 'theme.bottomPlayerBgRadius'
const tipOpacity = 'theme.searchTipOpacity'
const modeKeys = ['common.isAutoTheme', 'common.isDarkTheme']
const themeRow = key => 'themes:' + key
const remoteThemes = f => format.parseWebDAVZipFile('themes.zip', f.remote.get(f.path('themes'))).data
const captureOldThemeBaseline = async (f, remote = remoteThemes(f)) => {
  const local = f.helpers.projectWebDAVOrdinaryData('themes', await f.helpers.getAllDataForSync({ themes: true }, true))
  await f.shared.saveRecord(f.target('themes'), { local: f.shared.digest(local),
    remote: f.shared.digest(f.helpers.projectWebDAVOrdinaryData('themes', remote)) })
}
const updateRemoteThemeSettings = (f, changes) => {
  const cloud = remoteThemes(f)
  f.putResource('themes', { ...cloud, settings: { ...cloud.settings, ...changes } })
}

test('theme settings merge independent units once while preserving unresolved values and pack bytes', async () => {
  const f = fixture()
  f.storage.set('@theme', [theme()])
  f.files.set(root + '/fonts/test.ttf', file('fonts/test.ttf', 'font').data)
  await f.run('themes', 'upload')
  f.updateSetting({ [themeOpacity]: 55, [themeRadius]: 19 })
  updateRemoteThemeSettings(f, { [themeOpacity]: 65, [tipOpacity]: 25 })
  const writes = f.writes.length, reads = f.archiveParses, diskReads = f.resourceReads.length
  const rows = await f.run('themes')
  assert.deepEqual(rows.map(row => row.id), [themeRow(themeOpacity)])
  assert.equal(f.writes.length, writes + 1)
  assert.equal(f.archiveParses - reads, 1)
  assert.equal(f.resourceReads.length - diskReads, 1)
  assert.equal(f.settings[themeOpacity], 55)
  assert.equal(f.settings[themeRadius], 19)
  assert.equal(f.settings[tipOpacity], 25)
  assert.equal(remoteThemes(f).settings[themeOpacity], 65)
  assert.equal(remoteThemes(f).settings[themeRadius], 19)
  assert.equal(remoteThemes(f).settings[tipOpacity], 25)
  assert.equal(remoteThemes(f).privateFiles[0].data, file('fonts/test.ttf', 'font').data)
  assert.equal(f.restoredFiles.length, 0)
  assert.equal(f.themeReplacements, 0)
  assert.equal(f.refreshes, 0)
  // Packing/normalization must not cause upload loops or lose the unresolved side.
  assert.deepEqual(await f.run('themes'), rows)
  assert.equal(f.writes.length, writes + 1)
  assert.deepEqual(await f.run('themes','resolve',{[themeRow(themeOpacity)]:'remote'}), [])
  assert.equal(f.settings[themeOpacity],65)
  assert.equal(f.writes.length, writes + 1)
  assert.equal(f.restoredFiles.length,0)
  assert.equal(f.refreshes,0)
})

test('theme pack and other scalar conflicts remain unresolved after applying a single scalar', async () => {
  const f = fixture()
  f.storage.set('@theme', [theme()])
  f.files.set(root + '/fonts/test.ttf', file('fonts/test.ttf', 'local-font').data)
  await f.run('themes', 'upload')
  const before = await f.record('themes')
  f.updateSetting({ [themeOpacity]: 55, [themeRadius]: 30 })
  f.storage.set('@theme', [theme('#000')])
  const cloud = remoteThemes(f)
  f.putResource('themes', { ...cloud, themesData: [theme('#123')], settings: { ...cloud.settings, [themeOpacity]: 65, [themeRadius]: 25 } })
  const pending = await f.run('themes')
  assert.deepEqual(new Set(pending.map(row => row.id)), new Set([themeRow(themeOpacity), themeRow(themeRadius), 'themes:pack']))
  const writes = f.writes.length
  const remaining = await f.run('themes', 'resolve', { [themeRow(themeOpacity)]: 'remote' })
  assert.deepEqual(new Set(remaining.map(row => row.id)), new Set([themeRow(themeRadius), 'themes:pack']))
  assert.equal(f.settings[themeOpacity], 65)
  assert.equal(f.settings[themeRadius], 30)
  assert.equal(remoteThemes(f).settings[themeRadius], 25)
  assert.equal(f.writes.length, writes)
  assert.equal(f.restoredFiles.length, 0)
  assert.equal(f.themeReplacements, 0)
  assert.deepEqual((await f.record('themes')).mapping.pack, before.mapping.pack)
  assert.deepEqual(await f.run('themes'), remaining)
  const second = await f.run('themes', 'resolve', { [themeRow(themeRadius)]: 'local' })
  assert.deepEqual(second.map(row => row.id), ['themes:pack'])
  assert.equal(remoteThemes(f).settings[themeRadius], 30)
  assert.equal(f.writes.length, writes + 1)
  assert.equal(f.themeReplacements, 0)
})

test('old aggregate-only theme baseline uses first per-unit comparison, without silently overwriting', async () => {
  for (const changedSide of ['none', 'local', 'remote', 'both']) {
    const f = fixture()
    await f.run('themes','upload')
    await captureOldThemeBaseline(f)
    if (changedSide === 'local' || changedSide === 'both') f.updateSetting({ [themeOpacity]: 55 })
    if (changedSide === 'remote' || changedSide === 'both') updateRemoteThemeSettings(f,{[themeRadius]:23})
    const writes = f.writes.length
    const rows = await f.run('themes')
    const expected = [
      ...(['local','both'].includes(changedSide) ? [themeRow(themeOpacity)] : []),
      ...(['remote','both'].includes(changedSide) ? [themeRow(themeRadius)] : []),
    ]
    assert.deepEqual(new Set(rows.map(row => row.id)),new Set(expected))
    assert.equal(f.writes.length,writes)
    assert.equal(f.settings[themeRadius],16)
    assert.equal(remoteThemes(f).settings[themeOpacity],95)
    const record = await f.record('themes')
    assert.ok(record.mapping)
    for (const id of expected) assert.equal(record.mapping[id.slice(7)],undefined)
  }
})

test('old aggregate-only unequal resource snapshots require a pack choice instead of overwriting', async () => {
  const f=fixture()
  f.storage.set('@theme',[theme()])
  const font = file('fonts/test.ttf','font')
  f.files.set(root+'/'+font.path,font.data)
  await f.run('themes','upload')
  const cloud=remoteThemes(f)
  f.putResource('themes',{...cloud,privateFiles:[]})
  await captureOldThemeBaseline(f)
  const writes=f.writes.length
  assert.deepEqual((await f.run('themes')).map(row=>row.id),[themeRow('pack')])
  assert.equal(f.writes.length,writes)
  assert.ok(f.files.has(root+'/'+font.path))
  assert.deepEqual(remoteThemes(f).privateFiles,[])
})

test('theme mode is a single three-state unit and old ambiguous partial mode preserves local selection', async () => {
  const f=fixture()
  await f.run('themes','upload')
  f.updateSetting({[modeKeys[0]]:true,[modeKeys[1]]:false})
  updateRemoteThemeSettings(f,{[modeKeys[0]]:false,[modeKeys[1]]:true})
  const rows=await f.run('themes')
  assert.deepEqual(rows.map(row=>row.id),[themeRow('darkMode')])
  assert.equal(rows[0].local,'system')
  assert.equal(rows[0].remote,'dark')
  await f.run('themes','resolve',{[rows[0].id]:'remote'})
  assert.equal(f.settings[modeKeys[0]],false)
  assert.equal(f.settings[modeKeys[1]],true)
  assert.equal(f.refreshes,1)
  assert.equal(f.themeReplacements,0)
  f.putResource('themes',{settings:{[modeKeys[0]]:true}})
  await f.run('themes','download')
  assert.equal(f.settings[modeKeys[0]],true)
  assert.equal(f.settings[modeKeys[1]],false)
  f.putResource('themes',{settings:{[modeKeys[0]]:false}})
  await f.run('themes','download')
  assert.equal(f.settings[modeKeys[0]],true)
  assert.equal(f.settings[modeKeys[1]],false)
  assert.equal(f.refreshes,2)
  assert.equal(f.themeReplacements,0)
})

test('scalar-only theme upload preserves prior cloud raw metadata, legacy fields and unrelated archive files', async () => {
  const f = fixture()
  await f.run('themes','upload')
  const cloud = remoteThemes(f)
  f.remote.set(f.path('themes'), zip.createZip([
    { name:'themes.json', data: JSON.stringify({ version:'3', lastModified:1,
      x:'preserve', data:{...cloud,privateFiles:undefined,extra:1,settings:{...cloud.settings,'theme.picOpacity':40,'unknown.extra':'keep'}} }) },
    { name:'unowned/resource.txt',data:'keep' },
  ]))
  // Establish a new per-field baseline before changing only one scalar.
  await f.run('themes','download')
  f.updateSetting({[themeOpacity]:50})
  const parses=f.archiveParses, count=f.writes.length
  assert.deepEqual(await f.run('themes'),[])
  assert.equal(f.archiveParses-parses,1)
  assert.equal(f.writes.length,count+1)
  const archive=zip.parseZip(f.remote.get(f.path('themes')),true)
  const metadata=JSON.parse(archive.find(entry=>entry.name==='themes.json').dataStr)
  assert.equal(metadata.x,'preserve')
  assert.equal(metadata.data.extra,1)
  assert.equal(metadata.data.settings['theme.picOpacity'],40)
  assert.equal(metadata.data.settings['unknown.extra'],'keep')
  assert.equal(archive.find(entry=>entry.name==='unowned/resource.txt').dataStr,'keep')
  assert.equal(metadata.data.settings[themeOpacity],50)
})

test('theme write success before local apply failure records only completed units', async () => {
  const f=fixture()
  await f.run('themes','upload')
  f.updateSetting({[themeOpacity]:55})
  updateRemoteThemeSettings(f,{[themeRadius]:25})
  f.failFlush('next-apply')
  await assert.rejects(f.run('themes'),/persistence failure/)
  assert.equal(remoteThemes(f).settings[themeOpacity],55)
  const partial=await f.record('themes')
  assert.equal(partial.mapping[themeOpacity].local,f.shared.digest(55))
  assert.equal(partial.mapping[themeOpacity].remote,f.shared.digest(55))
  assert.notEqual(partial.mapping[themeRadius].remote,f.shared.digest(25))
  const writes=f.writes.length
  f.failFlush(false)
  assert.deepEqual(await f.run('themes'),[])
  assert.equal(f.settings[themeRadius],25)
  assert.equal(f.writes.length,writes)
})

test('theme 412 recalculates conflicts for new remote archive and rejects the stale application', async () => {
  const f=fixture()
  await f.run('themes','upload')
  f.updateSetting({[themeOpacity]:55})
  updateRemoteThemeSettings(f,{[themeOpacity]:65})
  const rows=await f.run('themes')
  f.onWrite(()=>{
    updateRemoteThemeSettings(f,{[themeOpacity]:75})
    return 'precondition_failed'
  })
  const count=f.archiveParses
  await assert.rejects(f.run('themes','resolve',{[rows[0].id]:'local'}),/云端已变化/)
  assert.equal(f.archiveParses-count,2)
  assert.equal(remoteThemes(f).settings[themeOpacity],75)
  assert.equal((await f.record('themes')).conflicts[0].remote,'75')
  assert.equal(f.settings[themeOpacity],55)
})

test('theme PUT followed by local edit advances only sent snapshot and does not apply stale remote patch', async () => {
  const f=fixture()
  await f.run('themes','upload')
  f.updateSetting({[themeOpacity]:55})
  f.onWrite(()=>f.updateSetting({[themeOpacity]:70}))
  updateRemoteThemeSettings(f,{[themeRadius]:25})
  await assert.rejects(f.run('themes'),/同步内容已变化/)
  assert.equal(f.settings[themeOpacity],70)
  assert.equal(f.settings[themeRadius],16)
  assert.equal(remoteThemes(f).settings[themeOpacity],55)
  const partial=await f.record('themes')
  assert.equal(partial.mapping[themeOpacity].local,f.shared.digest(55))
  assert.equal(partial.mapping[themeOpacity].remote,f.shared.digest(55))
  assert.equal(partial.mapping[themeRadius].local,f.shared.digest(16))
  assert.equal(partial.mapping[themeRadius].remote,f.shared.digest(16))
  f.onWrite(undefined)
  assert.deepEqual(await f.run('themes'),[])
  assert.equal(remoteThemes(f).settings[themeOpacity],70)
  assert.equal(f.settings[themeRadius],25)
})

test('legacy theme pack without selected ID does not orphan selected local custom theme or its retained font', async () => {
  const f=fixture()
  const selected={...theme(),id:'user_theme_selected'}
  const other={...theme('#aaa'),id:'user_theme_other'}
  f.storage.set('@theme',[selected])
  f.files.set(root+'/fonts/test.ttf',file('fonts/test.ttf','oldfont').data)
  f.updateSetting({'theme.id':selected.id})
  f.putResource('themes',{settings:{[themeOpacity]:60},themesData:[other],
    privateFiles:[file('fonts/test.ttf','newfont')]})
  await f.run('themes','download')
  assert.equal(f.settings['theme.id'],selected.id)
  assert.ok(f.storage.get('@theme').some(item=>item.id===selected.id))
  assert.equal(f.files.get(root+'/fonts/test.ttf'),file('fonts/test.ttf','oldfont').data)
  assert.equal(f.settings[themeOpacity],60)
  const writes=f.writes.length
  assert.deepEqual(await f.run('themes'),[])
  assert.equal(f.writes.length,writes)
})

test('theme-pack downloads and dark state apply together once while an independent scalar uploads', async () => {
  const f=fixture()
  await f.run('themes','upload')
  f.updateSetting({[themeOpacity]:55})
  const cloud=remoteThemes(f)
  const chosen={...theme('#aaa'),id:'user_theme_remote'}
  f.putResource('themes',{...cloud,settings:{...cloud.settings,'theme.id':chosen.id,[modeKeys[0]]:false,[modeKeys[1]]:true},
    themesData:[chosen],privateFiles:[file('fonts/test.ttf','remote-font')]})
  const writes=f.writes.length
  assert.deepEqual(await f.run('themes'),[])
  assert.equal(f.writes.length,writes+1)
  assert.equal(remoteThemes(f).settings[themeOpacity],55)
  assert.equal(f.settings['theme.id'],chosen.id)
  assert.equal(f.settings[modeKeys[1]],true)
  assert.deepEqual(f.storage.get('@theme').map(item=>item.id),[chosen.id])
  assert.deepEqual(f.restoredFiles,[root+'/fonts/test.ttf'])
  assert.equal(f.refreshes,1)
  assert.equal(f.themeReplacements,1)
  // The independent images switch remains effective on a fresh device.
  assert.equal(f.files.has(root+'/theme_images/cover.jpg'),false)
  assert.equal(f.settings[bg],'')
  assert.ok(f.calls.every(call=>!call[1].endsWith('images.zip')))
  assert.deepEqual(await f.run('themes'),[])
  assert.equal(f.writes.length,writes+1)
  assert.equal(f.refreshes,1)
})

test('an unresolved theme pack does not block independent scalar uploads and downloads', async () => {
  const f=fixture()
  f.storage.set('@theme',[theme()])
  await f.run('themes','upload')
  const cloud=remoteThemes(f)
  const local={...theme('#aaa'),name:'Local'}
  const incoming={...theme('#bbb'),name:'Remote'}
  f.storage.set('@theme',[local])
  f.updateSetting({[themeOpacity]:55})
  f.putResource('themes',{...cloud,settings:{...cloud.settings,[themeRadius]:20},themesData:[incoming]})
  const writes=f.writes.length
  const rows=await f.run('themes')
  assert.deepEqual(rows.map(row=>row.id),[themeRow('pack')])
  assert.equal(f.writes.length,writes+1)
  assert.equal(f.settings[themeRadius],20)
  assert.equal(remoteThemes(f).settings[themeOpacity],55)
  assert.equal(f.storage.get('@theme')[0].name,'Local')
  assert.equal(remoteThemes(f).themesData[0].name,'Remote')
  assert.equal(f.themeReplacements,0)
  assert.equal(f.refreshes,0)
  await f.run('themes','resolve',{[rows[0].id]:'local'})
  assert.equal(f.writes.length,writes+2)
  assert.equal(remoteThemes(f).themesData[0].name,'Local')
  assert.deepEqual(await f.run('themes'),[])
  assert.equal(f.writes.length,writes+2)
})

test('forced scalar-only old theme backup downloads do not touch selected custom theme; upload retains unrelated data', async () => {
  const f=fixture()
  const selected={...theme(),id:'user_theme_local'}
  f.storage.set('@theme',[selected])
  const font=file('fonts/test.ttf','font')
  f.files.set(root+'/'+font.path,font.data)
  f.updateSetting({'theme.id':selected.id})
  f.remote.set(f.path('themes'),zip.createZip([
    {name:'themes.json',data:JSON.stringify({version:'3',lastModified:1,data:{
      settings:{[themeOpacity]:50,'unknown.custom':'preserve','common.isAutoTheme':false},
      extension:'legacy'
    }})},
    {name:'foreign.txt',data:'keep'},
  ]))
  await f.run('themes','download')
  assert.equal(f.settings[themeOpacity],50)
  assert.equal(f.settings['theme.id'],selected.id)
  assert.deepEqual(f.storage.get('@theme'),[selected])
  assert.equal(f.files.get(root+'/'+font.path),font.data)
  assert.equal(f.refreshes,0)
  assert.equal(f.themeReplacements,0)
  assert.equal(f.restoredFiles.length,0)
  assert.equal(f.writes.length,0)
  f.updateSetting({[themeRadius]:20})
  await f.run('themes','upload')
  const archive=zip.parseZip(f.remote.get(f.path('themes')),true)
  const meta=JSON.parse(archive.find(entry=>entry.name==='themes.json').dataStr).data
  assert.equal(meta.settings['theme.id'],selected.id)
  assert.equal(meta.settings['unknown.custom'],'preserve')
  assert.equal(meta.settings[themeRadius],20)
  assert.equal(meta.extension,'legacy')
  assert.equal(archive.find(entry=>entry.name==='foreign.txt').dataStr,'keep')
  assert.equal(archive.find(entry=>entry.name===font.path).dataStr,'font')
  assert.equal(f.writes.length,1)
})

test('unchanged, scalar-only and mixed theme rounds transfer actual full ZIP bytes once', async t => {
  const f=fixture()
  const selected={...theme(),id:'user_theme_local'}
  f.storage.set('@theme',[selected])
  f.updateSetting({'theme.id':selected.id})
  const font=file('fonts/test.ttf','f'.repeat(256*1024))
  f.files.set(root+'/'+font.path,font.data)
  await f.run('themes','upload')
  const snapshot=()=>({getCount:f.responseBytes.length,putCount:f.requestBytes.length,
    getBytes:f.responseBytes.reduce((a,b)=>a+b,0),putBytes:f.requestBytes.reduce((a,b)=>a+b,0),
    parses:f.archiveParses,resourceReads:f.resourceReads.length,resourceWrites:f.restoredFiles.length,
    listReplacements:f.themeReplacements,refreshes:f.refreshes})
  const measure=async (name,run,expected)=>{
    const before=snapshot()
    await run()
    const after=snapshot()
    const delta=Object.fromEntries(Object.keys(after).map(key=>[key,after[key]-before[key]]))
    t.diagnostic(name+' '+JSON.stringify(delta))
    for(const [key,value] of Object.entries(expected)) assert.equal(delta[key],value,name+':'+key)
    assert.ok(delta.getBytes>=256*1024)
    if(delta.putCount) assert.ok(delta.putBytes>=256*1024)
  }
  await measure('unchanged',()=>f.run('themes'),{getCount:1,putCount:0,parses:1,resourceReads:1,resourceWrites:0,listReplacements:0,refreshes:0})
  f.updateSetting({[themeOpacity]:55})
  await measure('scalar upload',()=>f.run('themes'),{getCount:1,putCount:1,parses:1,resourceReads:1,resourceWrites:0,listReplacements:0,refreshes:0})
  updateRemoteThemeSettings(f,{[themeRadius]:20})
  await measure('scalar download',()=>f.run('themes'),{getCount:1,putCount:0,parses:1,resourceReads:1,resourceWrites:0,listReplacements:0,refreshes:0})
  f.updateSetting({[themeOpacity]:65})
  const cloud=remoteThemes(f)
  const chosen={...theme('#aaa'),id:'user_theme_remote'}
  f.putResource('themes',{...cloud,settings:{...cloud.settings,'theme.id':chosen.id,[modeKeys[1]]:true},
    themesData:[chosen],privateFiles:[file(font.path,'g'.repeat(256*1024))]})
  await measure('mixed scalar upload + pack/dark download',()=>f.run('themes'),{getCount:1,putCount:1,parses:1,resourceReads:2,resourceWrites:1,listReplacements:1,refreshes:1})
  assert.equal(f.settings['theme.id'],chosen.id)
  assert.equal(f.settings[themeOpacity],65)
})

const settingId = key => 'settings:' + key
const ignore = (f, id, enabled = true) => {
  const list = f.settings['sync.webdav.ignoredSettings'] ?? []
  const versions = f.settings['sync.webdav.ignoredSettingRevisions'] ?? {}
  f.updateSetting({
    'sync.webdav.ignoredSettings': enabled ? [...list, id] : list.filter(item => item !== id),
    'sync.webdav.ignoredSettingRevisions': { ...versions, [id]: (versions[id] ?? 0) + 1 },
  })
}

test('settings ignore preserves both sides in automatic/manual sync and both explicit overwrite directions', async () => {
  for (const mode of ['sync', 'upload', 'download']) {
    const f = fixture()
    await f.run('settings', 'upload')
    ignore(f, settingId(quality))
    const before = f.getSettings().data
    f.updateSetting({ [quality]: 'flac', [ordinaryNumber]: mode === 'download' ? 250 : 300 })
    f.putSettings({ ...before, [quality]: '192k', [ordinaryNumber]: mode === 'download' ? 350 : 250 })
    const count = f.writes.length
    assert.deepEqual(await f.run('settings', mode), [])
    assert.equal(f.settings[quality], 'flac')
    assert.equal(f.getSettings().data[quality], '192k')
    assert.equal(f.settings[ordinaryNumber], mode === 'download' ? 350 : 300)
    assert.equal(f.getSettings().data[ordinaryNumber], f.settings[ordinaryNumber])
    assert.equal((await f.record('settings')).mapping[quality], undefined)
    assert.equal(f.writes.length - count, mode === 'download' ? 0 : 1)
    const body = f.remote.get(f.path('settings'))
    f.updateSetting({ [quality]: 'hires' })
    await f.run('settings')
    assert.equal(f.remote.get(f.path('settings')), body)
    assert.equal(f.settings[quality], 'hires')
  }
})

test('ignored setting stays absent on a newly created cloud file, and a missing ignored key does not clear local', async () => {
  const f = fixture()
  ignore(f, settingId(quality))
  await f.run('settings', 'upload')
  assert.equal(Object.hasOwn(f.getSettings().data, quality), false)
  f.updateSetting({ [quality]: 'flac' })
  f.putSettings({ [ordinaryNumber]: 320 })
  await f.run('settings', 'download')
  assert.equal(f.settings[quality], 'flac')
  assert.equal(f.settings[ordinaryNumber], 320)
  assert.equal(f.getSettings().data[quality], undefined)
})

test('canonical settings retains its ignored eligible remote value but does not import it locally', async () => {
  const f = fixture()
  ignore(f, settingId(quality))
  f.putSettings({ [quality]: 'flac', [ordinaryNumber]: 250 })
  assert.deepEqual(await f.run('settings'), [])
  assert.equal(f.settings[quality], '320k')
  assert.equal(f.getSettings().data[quality], 'flac')
  assert.equal((await f.record('settings')).mapping[quality], undefined)
  const writes = f.writes.length
  assert.deepEqual(await f.run('settings'), [])
  assert.equal(f.writes.length, writes)
})

test('all eligible setting and theme units ignored skip the missing file and do not write or read', async () => {
  const f = fixture()
  for (const key of Object.keys(f.settings)) {
    const id = f.helpers.webdavSettingItemId(key)
    if (id && !f.helpers.isIgnoredWebDAVItem(id)) ignore(f, id)
  }
  for (const mode of ['sync', 'upload', 'download']) {
    assert.deepEqual(await f.run('settings', mode), [])
    assert.deepEqual(await f.run('themes', mode), [])
  }
  assert.equal(f.calls.length, 0)
  assert.equal(f.remote.size, 0)
})

test('ignore/unignore without intervening sync invalidates each historical target and unresolved previews never resurrect a baseline', async () => {
  const f = fixture()
  // Both independent targets have a common old value.
  for (const folder of ['/A/', '/B/']) {
    f.setFolder(folder)
    await f.run('settings', 'upload')
  }
  ignore(f, settingId(quality))
  f.updateSetting({ [quality]: 'flac' })
  ignore(f, settingId(quality), false)
  for (const folder of ['/A/', '/B/']) {
    f.setFolder(folder)
    const writes = f.writes.length
    assert.deepEqual((await f.run('settings')).map(row => row.id), [settingId(quality)])
    assert.equal((await f.record('settings')).mapping[quality], undefined)
    assert.equal(f.writes.length, writes)
    f.putSettings({ ...f.getSettings().data, [quality]: 'flac' })
    assert.deepEqual(await f.run('settings', 'inspect'), [])
    assert.equal((await f.record('settings')).mapping[quality], undefined)
    f.putSettings({ ...f.getSettings().data, [quality]: '320k' })
    assert.deepEqual((await f.run('settings')).map(row => row.id), [settingId(quality)])
    assert.equal(f.writes.length, writes)
  }
  // A real successful equality establishes a new baseline; then future one-sided change syncs.
  f.putSettings({ ...f.getSettings().data, [quality]: 'flac' })
  assert.deepEqual(await f.run('settings'), [])
  f.updateSetting({ [quality]: 'hires' })
  assert.deepEqual(await f.run('settings'), [])
  assert.equal(f.getSettings().data[quality], 'hires')
})

test('reduced pending scope accepts remaining choices only with an exact old fence', async () => {
  for (const stale of ['none', 'local', 'remote', 'unignore']) {
    const f = fixture()
    await f.run('settings', 'upload')
    f.updateSetting({ [quality]: 'flac', [ordinaryNumber]: 300 })
    f.putSettings({ ...f.getSettings().data, [quality]: '192k', [ordinaryNumber]: 350 })
    assert.deepEqual(new Set((await f.run('settings')).map(row => row.id)), new Set([settingId(quality), settingId(ordinaryNumber)]))
    ignore(f, settingId(quality))
    if (stale === 'local') f.updateSetting({ [ordinaryNumber]: 330 })
    if (stale === 'remote') f.putSettings({ ...f.getSettings().data, [ordinaryNumber]: 380 })
    if (stale === 'unignore') ignore(f, settingId(quality), false)
    const writes = f.writes.length
    if (stale === 'none') {
      assert.deepEqual(await f.run('settings', 'resolve', { [settingId(ordinaryNumber)]: 'local' }), [])
      assert.equal(f.getSettings().data[ordinaryNumber], 300)
      assert.equal(f.writes.length, writes + 1)
      assert.equal(f.getSettings().data[quality], '192k')
    } else {
      await assert.rejects(f.run('settings', 'resolve', { [settingId(ordinaryNumber)]: 'local' }), /同步内容已变化/)
      assert.equal(f.writes.length, writes)
      assert.equal(f.getSettings().data[quality], '192k')
    }
  }
})

test('local ignore metadata never enters ordinary backup and imported backup cannot change it', async () => {
  const f = fixture()
  ignore(f, settingId(quality))
  const list = [...f.settings['sync.webdav.ignoredSettings']]
  const versions = { ...f.settings['sync.webdav.ignoredSettingRevisions'] }
  const backup = await f.helpers.getAllDataForSync({ settings: true }, false)
  assert.equal(backup.settings['sync.webdav.ignoredSettings'], undefined)
  assert.equal(backup.settings['sync.webdav.ignoredSettingRevisions'], undefined)
  await f.helpers.restoreBackupData({ settings: {
    'sync.webdav.ignoredSettings': [], 'sync.webdav.ignoredSettingRevisions': {},
    [quality]: 'flac',
  } }, { settings: true })
  assert.deepEqual(f.settings['sync.webdav.ignoredSettings'], list)
  assert.deepEqual(f.settings['sync.webdav.ignoredSettingRevisions'], versions)
  // Ignoring concerns WebDAV only, normal backup restore still applies the value.
  assert.equal(f.settings[quality], 'flac')
})

test('theme ignore preserves pack, fonts, dark pair and scalar through both overwrite directions and bidirectional sync', async t => {
  for (const mode of ['sync', 'upload', 'download']) {
    const f = fixture()
    const local = { ...theme(), id: 'user_theme_local', name: 'Local custom' }
    const cloud = { ...theme('#aaa'), id: 'user_theme_cloud', name: 'Remote custom' }
    f.storage.set('@theme', [local])
    f.updateSetting({ 'theme.id': local.id })
    const font = file('fonts/test.ttf', 'l'.repeat(256 * 1024))
    f.files.set(root + '/' + font.path, font.data)
    await f.run('themes', 'upload')
    for (const key of ['pack', 'darkMode', themeOpacity]) ignore(f, themeRow(key))
    f.updateSetting({ [modeKeys[0]]:true, [modeKeys[1]]:false, [themeOpacity]:55,
      [themeRadius]: mode === 'download' ? 16 : 20 })
    const old = remoteThemes(f)
    f.putResource('themes', { ...old, settings: { ...old.settings, 'theme.id':cloud.id,
      [modeKeys[0]]:false, [modeKeys[1]]:true, [themeOpacity]:75, [themeRadius]:mode === 'download' ? 24 : 16 },
      themesData:[cloud], privateFiles:[file(font.path,'r'.repeat(256 * 1024))] })
    const before = remoteThemes(f), reads=f.resourceReads.length, plots=f.archiveParses, writes=f.writes.length
    const requests = f.calls.length
    assert.deepEqual(await f.run('themes', mode), [])
    const after = remoteThemes(f)
    assert.equal(after.settings['theme.id'], cloud.id)
    assert.deepEqual(after.themesData, before.themesData)
    assert.deepEqual(after.privateFiles, before.privateFiles)
    assert.equal(after.settings[modeKeys[0]], false)
    assert.equal(after.settings[modeKeys[1]], true)
    assert.equal(after.settings[themeOpacity], 75)
    assert.equal(f.settings['theme.id'], local.id)
    assert.deepEqual(f.storage.get('@theme'), [local])
    assert.equal(f.files.get(root+'/'+font.path), font.data)
    assert.equal(f.settings[modeKeys[0]], true)
    assert.equal(f.settings[modeKeys[1]], false)
    assert.equal(f.settings[themeOpacity], 55)
    assert.equal(f.settings[themeRadius], mode === 'download' ? 24 : 20)
    assert.equal(after.settings[themeRadius], f.settings[themeRadius])
    assert.equal(f.resourceReads.length-reads, 0)
    assert.equal(f.archiveParses-plots,1)
    assert.equal(f.restoredFiles.length,0)
    assert.equal(f.themeReplacements,0)
    assert.equal(f.refreshes,0)
    assert.equal(f.writes.length-writes,mode === 'download' ? 0 : 1)
    const mapping = (await f.record('themes')).mapping
    for (const key of ['pack','darkMode',themeOpacity]) assert.equal(mapping[key],undefined)
    t.diagnostic(mode + ' network ' + JSON.stringify(f.calls.slice(requests).map(x=>x[0])) + '; resource reads 0, writes 0, one ZIP parse')
    const unchanged=f.writes.length
    assert.deepEqual(await f.run('themes'),[])
    assert.equal(f.writes.length,unchanged)
    assert.equal(f.resourceReads.length-reads,0)
  }
})

test('new theme ZIP never uploads absent ignored pack; canonical ZIP retains remote ignored pack and value', async () => {
  for (const legacy of [false,true]) {
    const f = fixture()
    ignore(f,themeRow('pack'));ignore(f,themeRow(themeOpacity))
    f.storage.set('@theme',[theme()])
    f.files.set(root+'/fonts/test.ttf',file('fonts/test.ttf','local').data)
    const other={...theme('#555'),id:'user_theme_remote'}
    const font=file('fonts/test.ttf','remote')
    if(legacy) f.putResource('themes',{settings:{'theme.id':other.id,[themeOpacity]:66,[themeRadius]:16},
      themesData:[other],privateFiles:[font]})
    assert.deepEqual(await f.run('themes'),[])
    const after=remoteThemes(f)
    assert.equal(after.settings['theme.id'],legacy?other.id:undefined)
    assert.equal(after.settings[themeOpacity],legacy?66:undefined)
    assert.equal(after.settings[themeRadius],16)
    assert.equal(after.themesData?.length,legacy?1:undefined)
    assert.deepEqual(after.privateFiles,legacy?[font]:[])
    assert.equal(f.settings['theme.id'],'editorial')
    assert.equal(f.settings[themeOpacity],95)
    assert.equal(f.resourceReads.length,0)
  }
})

test('theme pack can be ignored from old conflicting scope and remaining scalar resolves without losing resources', async () => {
  const f=fixture()
  f.storage.set('@theme',[theme()]);f.files.set(root+'/fonts/test.ttf',file('fonts/test.ttf','local').data)
  await f.run('themes','upload')
  f.updateSetting({[themeOpacity]:55})
  f.storage.set('@theme',[{...theme('#aaa'),name:'Local'}])
  const original=remoteThemes(f)
  f.putResource('themes',{...original,settings:{...original.settings,[themeOpacity]:65},
    themesData:[{...theme('#bbb'),name:'Cloud'}],privateFiles:[file('fonts/test.ttf','remote')]})
  assert.deepEqual(new Set((await f.run('themes')).map(row=>row.id)),new Set([themeRow(themeOpacity),themeRow('pack')]))
  ignore(f,themeRow('pack'))
  assert.deepEqual(await f.run('themes','resolve',{[themeRow(themeOpacity)]:'local'}),[])
  assert.equal(remoteThemes(f).settings[themeOpacity],55)
  assert.equal(remoteThemes(f).themesData[0].name,'Cloud')
  assert.equal(remoteThemes(f).privateFiles[0].data,file('fonts/test.ttf','remote').data)
  assert.equal(f.storage.get('@theme')[0].name,'Local')
  assert.equal(f.files.get(root+'/fonts/test.ttf'),file('fonts/test.ttf','local').data)
})

test('412 on ignored setting change cannot overwrite the cloud ignored value, next round preserves new raw value', async () => {
  const f=fixture()
  await f.run('settings','upload')
  ignore(f,settingId(quality))
  f.updateSetting({[ordinaryNumber]:300})
  f.onWrite(()=>{
    f.putSettings({...f.getSettings().data,[quality]:'flac'})
    return 'precondition_failed'
  })
  await assert.rejects(f.run('settings'),/云端已变化/)
  assert.equal(f.getSettings().data[quality],'flac')
  assert.equal(f.getSettings().data[ordinaryNumber],250)
  f.onWrite(undefined)
  assert.deepEqual(await f.run('settings'),[])
  assert.equal(f.getSettings().data[quality],'flac')
  assert.equal(f.getSettings().data[ordinaryNumber],300)
})

const profilesKey='playDetail.profiles'
const activate = (f,version,landscape) => {
  f.profile.beginPlayDetailProfileSync()
  try {
    const active=f.profile.activatePlayDetailProfile(version,landscape,f.settings[profilesKey],'fixture')
    f.updateSetting(active.settings)
  } finally { f.profile.endPlayDetailProfileSync() }
}
test('device-only portrait lyric font size preserves nested values across actual profile activation, while other fields sync', async () => {
  const f=fixture({ actualProfiles:true })
  await f.run('settings','upload')
  // Device-only fields never register as user ignored.
  // Local user changes each portrait profile through the original activation/edit path.
  activate(f,'v1',false); f.updateSetting({[fontSize]:310})
  activate(f,'v2',false); f.updateSetting({[fontSize]:320})
  f.profile.deactivatePlayDetailProfile('fixture')
  const old=f.getSettings().data
  const cloud=structuredClone(old[profilesKey])
  cloud.v1_portrait.lrcFontSize=180
  cloud.v2_portrait.lrcFontSize=190
  cloud.v2_portrait.coverRadius=31
  cloud.v2_landscape.lrcFontSize=333
  f.putSettings({...old,[fontSize]:190,[profilesKey]:cloud})
  f.updateSetting({[quality]:'flac'})
  assert.deepEqual(await f.run('settings'),[])
  const uploaded=f.getSettings().data
  assert.equal(uploaded[quality],'flac')
  assert.equal(uploaded[fontSize],190)
  assert.equal(uploaded[profilesKey].v1_portrait.lrcFontSize,180)
  assert.equal(uploaded[profilesKey].v2_portrait.lrcFontSize,190)
  assert.equal(f.settings[profilesKey].v1_portrait.lrcFontSize,310)
  assert.equal(f.settings[profilesKey].v2_portrait.lrcFontSize,320)
  assert.equal(f.settings[profilesKey].v2_portrait.coverRadius,31)
  activate(f,'v1',false);assert.equal(f.settings[fontSize],310)
  activate(f,'v2',false);assert.equal(f.settings[fontSize],320)
  activate(f,'v2',true);assert.equal(f.settings['playDetail.horizontal.style.lrcFontSize'],220)
})

test('upload never fills absent device profile leaves and retains the cloud value when present', async () => {
  const f=fixture({ actualProfiles:true })
  await f.run('settings','upload')
  const data=f.getSettings().data
  assert.equal(data[fontSize],undefined)
  assert.equal(data[profilesKey].v1_portrait.lrcFontSize,undefined)
  assert.equal(data[profilesKey].v2_portrait.lrcFontSize,undefined)
  assert.equal(data[profilesKey].v1_landscape.lrcFontSize,undefined)
  const prior=structuredClone(data[profilesKey]);prior.v1_portrait.lrcFontSize=777
  f.putSettings({...data,[profilesKey]:prior})
  activate(f,'v2',false);f.updateSetting({'playDetail.style.coverRadius':25})
  await f.run('settings','upload')
  const cloud=f.getSettings().data[profilesKey]
  assert.equal(cloud.v1_portrait.lrcFontSize,777)
  assert.equal(Object.hasOwn(cloud.v2_portrait,'lrcFontSize'),false)
  assert.equal(cloud.v2_portrait.coverRadius,25)
  assert.equal(f.settings[profilesKey].v2_portrait.lrcFontSize,250)
})

test('legacy shadow values and stored shadow comparisons never participate; nine ordinary profile fields can be ignored', async () => {
  const f=fixture({actualProfiles:true})
  activate(f,'v2',false)
  await f.run('settings','upload')
  const prior=await f.record('settings')
  const cloud=f.getSettings().data
  cloud[fontSize]=190
  cloud['playDetail.style.coverRadius']=30
  f.putSettings(cloud)
  await f.shared.saveRecord(f.target('settings'),{...prior,mapping:{...prior.mapping,[fontSize]:{local:'old',remote:'old'},'playDetail.style.coverRadius':{local:'old',remote:'old'}}})
  const writes=f.writes.length
  assert.deepEqual(await f.run('settings'),[])
  assert.equal(f.writes.length,writes)
  assert.equal(f.settings[fontSize],250)
  assert.equal(f.settings['playDetail.style.coverRadius'],16)
  assert.equal((await f.record('settings')).mapping[fontSize],undefined)
  assert.equal((await f.record('settings')).mapping['playDetail.style.coverRadius'],undefined)
  const shadow='playDetail.style.coverRadius'
  ignore(f,settingId(shadow))
  f.updateSetting({[shadow]:25})
  const remote=structuredClone(f.getSettings().data)
  remote[profilesKey].v2_portrait.coverRadius=35
  remote[profilesKey].v2_portrait.showQuality=false
  f.putSettings(remote)
  await f.run('settings','download')
  assert.equal(f.settings[shadow],25)
  assert.equal(f.settings[profilesKey].v2_portrait.coverRadius,25)
  assert.equal(f.settings['playDetail.isShowQuality'],false)
  f.updateSetting({'playDetail.isShowQuality':true})
  await f.run('settings','upload')
  assert.equal(f.getSettings().data[profilesKey].v2_portrait.coverRadius,35)
  assert.equal(f.getSettings().data[profilesKey].v2_portrait.showQuality,true)
  // The old flat field is preserved verbatim, never rewritten from the local shadow.
  assert.equal(f.getSettings().data[shadow],30)
  const backup=await f.helpers.getAllDataForSync({settings:true})
  assert.equal(backup.settings[shadow],25)
  assert.equal(backup.settings[profilesKey].v2_portrait.coverRadius,25)
})

test('whole profile ignore also covers derived shadows in both directions and invalidates historical aliases when restored', async () => {
  const f=fixture({ actualProfiles:true })
  await f.run('settings','upload')
  ignore(f,settingId(profilesKey))
  const cloud=structuredClone(f.getSettings().data[profilesKey]);cloud.v2_portrait.lrcFontSize=180
  cloud.v2_portrait.showQuality=false
  f.putSettings({...f.getSettings().data,[fontSize]:180,[profilesKey]:cloud,'playDetail.isShowQuality':false,[quality]:'flac'})
  await f.run('settings','download')
  assert.equal(f.settings[quality],'flac')
  assert.equal(f.settings[profilesKey].v2_portrait.lrcFontSize,250)
  assert.equal(f.settings['playDetail.isShowQuality'],true)
  activate(f,'v2',false);f.updateSetting({[fontSize]:310})
  await f.run('settings','upload')
  assert.equal(f.getSettings().data[fontSize],180)
  assert.equal(f.getSettings().data[profilesKey].v2_portrait.lrcFontSize,180)
  assert.equal(f.getSettings().data['playDetail.isShowQuality'],false)
  assert.equal(f.settings[profilesKey].v2_portrait.lrcFontSize,310)
  ignore(f,settingId(profilesKey),false)
  const rows=await f.run('settings')
  assert(rows.some(row=>row.id===settingId(profilesKey)))
  assert(!rows.some(row=>row.id===settingId(fontSize)))
  assert.equal((await f.record('settings')).mapping[profilesKey],undefined)
  assert.equal((await f.record('settings')).mapping[fontSize],undefined)
})

test('profile conflict summaries omit ignored nested fields; unignore invalidates composite history', async () => {
  const f=fixture({ actualProfiles:true })
  await f.run('settings','upload')
  const shadow='playDetail.isShowQuality'
  ignore(f,settingId(shadow))
  await f.run('settings')
  const local=structuredClone(f.settings[profilesKey]);local.v2_portrait.coverRadius=25
  local.v2_portrait.lrcFontSize=333
  f.updateSetting({[profilesKey]:local})
  const cloud=structuredClone(f.getSettings().data[profilesKey]);cloud.v2_portrait.coverRadius=29
  cloud.v2_portrait.lrcFontSize=444
  f.putSettings({...f.getSettings().data,[profilesKey]:cloud})
  const row=(await f.run('settings')).find(row=>row.id===settingId(profilesKey))
  assert(row)
  assert.equal(JSON.parse(row.local).v2_portrait.lrcFontSize,undefined)
  assert.equal(JSON.parse(row.local).v2_portrait.showQuality,undefined)
  assert.equal(JSON.parse(row.remote).v2_portrait.showQuality,undefined)
  assert.equal(JSON.parse(row.remote).v2_portrait.lrcFontSize,undefined)
  assert.equal(JSON.parse(row.local).v2_portrait.coverRadius,25)
  assert.equal(JSON.parse(row.remote).v2_portrait.coverRadius,29)
  ignore(f,settingId(shadow),false)
  await assert.rejects(f.run('settings','resolve',{[row.id]:'local'}),/同步内容已变化/)
  assert.equal((await f.record('settings')).mapping[profilesKey],undefined)
  assert.equal(f.getSettings().data[profilesKey].v2_portrait.lrcFontSize,444)
})

test('unknown-only settings are valid; download skips, ordinary upload preserves opaque values and never restores removed keys', async () => {
  const f=fixture()
  const stale='common.alwaysKeepStatusbarHeight'
  f.settings[stale]=true
  f.putSettings({[stale]:false,'upstream.futureSetting':{x:1},settings:{[ordinaryNumber]:999}})
  assert.deepEqual(await f.run('settings','download'),[])
  assert.equal(f.settings[ordinaryNumber],250)
  assert.equal(f.settings[stale],true)
  assert.equal(f.writes.length,0)
  assert.deepEqual(await f.run('settings'),[])
  const cloud=f.getSettings().data
  assert.equal(cloud[stale],false)
  assert.deepEqual(cloud['upstream.futureSetting'],{x:1})
  assert.deepEqual(cloud.settings,{[ordinaryNumber]:999})
  assert.equal(cloud[ordinaryNumber],250)
  assert.equal(f.helpers.webdavSettingDomain(stale),undefined)
  for(const key of ['common.xiaomusic_did','common.customAppIconPath','common.customAppIconTransform','player.debugLyricOverlay','playDetail.bgTuneRev'])
    assert.equal(f.helpers.webdavSettingDomain(key),undefined)
})

test('stale baseline and ignore metadata are filtered without deleting active theme units or accepting stale preview',async()=>{
  const f=fixture()
  const stale='common.alwaysKeepStatusbarHeight'
  const id=settingId(stale)
  f.settings['sync.webdav.ignoredSettings']=[id,'themes:pack','themes:darkMode']
  f.settings['sync.webdav.ignoredSettingRevisions']={[id]:9,'themes:pack':1,'themes:darkMode':2}
  assert.deepEqual(f.helpers.getWebDAVSettingScope('settings'),{ignored:[],revisions:{}})
  assert.deepEqual(f.helpers.getWebDAVSettingScope('themes'),{ignored:['darkMode','pack'],revisions:{pack:1,darkMode:2}})
  f.putSettings({[quality]:'flac',[ordinaryNumber]:250,[stale]:false})
  const target=f.target('settings'), valid=settingId(quality)
  await f.shared.saveRecord(target,{mapping:{[stale]:{local:'x',remote:'y'}},
    settingScope:{ignored:[stale],revisions:{[stale]:9}},
    conflicts:[{id:valid,group:'settings',title:quality,local:'320k',remote:'flac'}],fence:'old-fence'})
  await assert.rejects(f.run('settings','resolve',{[valid]:'remote'}),/同步内容已变化/)
  assert.equal(f.settings[quality],'320k')
  assert.equal((await f.record('settings')).mapping[stale],undefined)
  assert.deepEqual((await f.record('settings')).conflicts.map(row=>row.id),[valid])
  assert.deepEqual(await f.run('settings','resolve',{[valid]:'remote'}),[])
  assert.equal(f.settings[quality],'flac')
})

test('device-specific settings stay local across every WebDAV settings direction and remain in local backups', async () => {
  const f = fixture()
  const deviceKeys = [
    ...f.profile.devicePlayDetailProfileKeys,
    'common.localMusic.enableDurationFilter',
    'common.localMusic.minDuration',
    'common.homeFeedSource',
    'common.myPageSource',
    'player.startupAutoPlay',
    'player.startupPushPlayDetailScreen',
    'player.timeoutExitPlayed',
    'player.isHandleAudioFocus',
    'player.isShowBluetoothLyric',
    'playDetail.isKeepAwake',
    'player.isEnableSoundSetting',
    'player.liquidGlassEnabled',
    'player.liquidGlassOpacity',
    'player.liquidGlassShadow',
    'player.liquidGlassStyle',
    'player.liquidGlassEffect',
    'player.liquidGlassTintOpacity',
    'common.autoHidePlayBar',
    'common.showBackBtn',
    'common.xiaomusic_card_bg_opacity',
    'common.navOrder',
    'localRec.pageLayout',
    'player.isShowNotificationImage',
    'playDetail.bgMaskStyle',
    'list.isSaveScrollLocation',
    'menu.moveTo',
    'menu.changePosition',
    'menu.changeSource',
    'common.isAgreePact',
    'common.useSystemFileSelector',
    'common.localMusic.useMediaStore',
    'common.localMusic.blockEnabled',
    'common.isCarMode',
    'common.lockLandscape',
    'common.autoLandscapeOnCar',
    'common.xiaoai_cast',
    'common.xiaoai_enabled',
    'common.sectionExpandedStatus',
    'common.isEnableLog',
    'common.isEnableAccountLog',
    'common.isEnablePlayerLog',
    'common.isEnableSearchLog',
    'common.isEnableSyncLog',
    'common.isEnableXiaoaiLog',
    'common.isEnablePluginLog',
    'debug.showRelaySetting',
    'debug.showCkRefresh',
    'debug.showLiquidGlass',
    'player.debugCacheMode',
    'player.debugInjectFakeUrl',
    'player.isEnableAudioFxLog',
    'player.volume',
    'player.timeoutExit',
    'player.floatingPlayerLeftMargin',
    'player.floatingPlayerBottomMargin',
    'player.cacheSize',
    'desktopLyric.enable',
    'desktopLyric.isLock',
    'desktopLyric.position.x',
    'desktopLyric.position.y',
    'desktopLyric.width',
    'desktopLyric.maxLineNum',
    'desktopLyric.style.fontSize',
    'desktopLyric.style.opacity',
    'download.concurrentCount',
    'localRec.statsOpen',
    'localRec.statsRange',

  ]
  const defaults = load('src/config/defaultSetting.ts', {
    './constant': { SIDEBAR_NAV_IDS: [] }, '@/core/playDetailProfile': f.profile,
    '@/core/bgTune': { BG_TUNE_REV: 1, cloneOriginalTune: () => ({}) },
  }).default
  const local = Object.fromEntries(deviceKeys.map(key => {
    assert(Object.hasOwn(defaults, key), key)
    const value = defaults[key]
    return [key, typeof value === 'boolean' ? !value : typeof value === 'number' ? value + 1 : typeof value === 'string' ? value + '1' : { ...value, setting_sync: false }]
  }))
  const cloud = Object.fromEntries(deviceKeys.map(key => [key, defaults[key]]))
  Object.assign(f.settings, local)
  f.settings['download.writeLyric'] = true
  for (const key of deviceKeys) {
    assert.equal(f.helpers.webdavSettingDomain(key), undefined, key)
    assert.equal(f.helpers.isWebDAVIgnoreItem(settingId(key)), false, key)
  }
  for (const key of [quality, ordinaryNumber, 'player.isEnableAudioPreload', 'player.isShowLyricTranslation', 'download.writeLyric', 'playStats.enableXiaoai'])
    assert.equal(f.helpers.webdavSettingDomain(key), 'settings', key)
  const selection = { lists: false, playStats: false, downloadTasks: false, settings: true, userApis: false, themes: false, images: false, cookies: false, webAccounts: false }
  const backup = await f.helpers.getAllDataForSync(selection)
  for (const key of deviceKeys) assert.deepEqual(backup.settings[key], local[key], key)
  await f.run('settings', 'upload')
  for (const key of deviceKeys) assert(!Object.hasOwn(f.getSettings().data, key), key)
  const uploaded = f.getSettings().data
  f.putSettings({ ...uploaded, ...cloud, [quality]: 'flac' })
  await f.run('settings', 'download')
  assert.equal(f.settings[quality], 'flac')
  for (const key of deviceKeys) assert.deepEqual(f.settings[key], local[key], key)
  f.settings[quality] = '128k'
  await f.run('settings', 'sync')
  assert.equal(f.getSettings().data[quality], '128k')
  for (const key of deviceKeys) assert.deepEqual(f.getSettings().data[key], cloud[key], key)
  await f.run('settings', 'upload')
  for (const key of deviceKeys) assert.deepEqual(f.getSettings().data[key], cloud[key], key)
  const legacyKey = 'common.xiaoai_enabled'
  const legacyId = settingId(legacyKey)
  f.settings['sync.webdav.ignoredSettings'] = [legacyId, settingId(ordinaryNumber)]
  f.settings['sync.webdav.ignoredSettingRevisions'] = { [legacyId]: 3, [settingId(ordinaryNumber)]: 2 }
  assert.deepEqual(f.helpers.getWebDAVSettingScope('settings'), { ignored: [ordinaryNumber], revisions: { [ordinaryNumber]: 2 } })
  await f.shared.saveRecord(f.target('settings'), { ...(await f.record('settings')), mapping: { [legacyKey]: { local: 'old', remote: 'old' } }, conflicts: [{ id: legacyId, group: 'settings', title: legacyKey, local: 'true', remote: 'false' }] })
  assert(!(await f.run('settings')).some(({id}) => id === legacyId))
  assert.equal((await f.record('settings')).mapping[legacyKey], undefined)
  assert(!(await f.record('settings')).conflicts?.some(({id}) => id === legacyId))
  await f.helpers.restoreBackupData({ settings: { [legacyKey]: cloud[legacyKey] } }, selection)
  assert.equal(f.settings[legacyKey], cloud[legacyKey], 'local backup restore still applies device-only setting')
})

test('manager enumerates the actual portable settings and unique theme units, not excluded fields or image paths', () => {
  const f = fixture()
  const ids = f.helpers.getWebDAVIgnoreItems()
  assert.equal(ids.length,105)
  assert.equal(new Set(ids).size, ids.length)
  assert(ids.every(f.helpers.isWebDAVIgnoreItem))
  assert.deepEqual(new Set(ids.filter(id => id.startsWith('themes:'))), new Set([
    'themes:pack', 'themes:darkMode', 'themes:theme.dynamicBg', 'themes:theme.dynamicBgGlobal',
    'themes:theme.fontShadow', 'themes:theme.isLandscapeStretch', 'themes:theme.bottomPlayerBgOpacity',
    'themes:theme.bottomPlayerBgRadius', 'themes:theme.searchTipOpacity',
  ]))
  for (const key of ['player.playQuality', 'playDetail.profiles', 'player.playQualityBySource', 'download.fileName', 'playStats.enableXiaoai', ...[...f.profile.playDetailProfileShadowKeys].filter(key=>!f.profile.devicePlayDetailProfileKeys.has(key))])
    assert(ids.includes('settings:' + key), key)
  for (const key of [...f.profile.devicePlayDetailProfileKeys, 'download.path', 'player.volume', 'player.debugInjectFakeUrl', 'common.isEnableSyncLog', 'theme.customBgPicPath', 'common.tx_cookie', 'common.apiSource', 'sync.webdav.password', 'common.isCarMode', 'common.xiaoai_enabled'])
    assert(!ids.includes('settings:' + key), key)
})
