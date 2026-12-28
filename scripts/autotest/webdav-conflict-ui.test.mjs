import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const screen = new URL('../../src/screens/Home/Views/Setting/settings/Sync/', import.meta.url)
const dialog = readFileSync(new URL('WebDAVConflictDialog.tsx', screen), 'utf8')
const presentation = readFileSync(new URL('conflictPresentation.ts', screen), 'utf8')
const compile = (source, mocks = {}) => {
  const mod = { exports: {} }
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, {
    module: mod, exports: mod.exports, require: name => mocks[name] ?? {},
  })
  return mod.exports
}
let activeLocale = 'zh-cn'
let viewportWidth = 390
const lang = Object.fromEntries(['zh-cn', 'zh-tw'].map(locale => [
  locale, JSON.parse(readFileSync(new URL(`../../src/lang/${locale}.json`, import.meta.url), 'utf8')),
]))
const sharedLabels = compile(readFileSync(new URL('../../src/lang/index.ts', import.meta.url), 'utf8'), {
  './zh-cn.json': lang['zh-cn'], './zh-tw.json': lang['zh-tw'], './i18n': {},
})
const format = compile(presentation, { '@/lang': sharedLabels })
const translate = (key, values = {}) => Object.entries(values).reduce((msg, [k, v]) => msg.replaceAll('{' + k + '}', String(v)), lang[activeLocale][key] ?? '')
const jsx = (type, props) => ({ type, props })
const dialogMocks = {
  react: { forwardRef: render => render, useMemo: fn => fn(), useState: () => [undefined, () => {}] },
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'react-native': { View: 'View', Pressable: 'Pressable' },
  '@/components/common/ConfirmAlert': { default: 'ConfirmAlert', __esModule: true },
  '@/components/common/Text': { default: 'Text', __esModule: true },
  '@/lang': { useI18n: () => translate },
  '@/utils/hooks': { useWindowSize: () => ({ width: viewportWidth }) },
  '../../prts/useAk': { useAk: () => ({ ak: {}, s: x => x }) },
  '@/theme/themes/themes': { default: [{ id: 'editorial', name: '暖陶晨光' }], __esModule: true },
  './conflictPresentation': format,
  '@/core/sync/syncHelpers': { isWebDAVIgnoreItem: id => id.startsWith('settings:') || id.startsWith('themes:') },
  '../../prts/AkButton': { default: 'AkButton', __esModule: true },
}
const mod = { exports: compile(dialog, dialogMocks) }
const { collectConflictSelection } = mod.exports

const pending = [
  { id: 'song:n', group: 'playlists', title: 'Playlist name', local: 'L', remote: 'R' },
  { id: 'song:o', group: 'playlists', title: 'Playlist order', local: 'L', remote: 'R' },
  { id: 'userApis', title: 'Custom sources', local: 'L', remote: 'R' },
  { id: 'cookies:tx', title: 'QQ', local: 'L', remote: 'R', remoteMissing: true },
]

test('no WebDAV choice is selected initially', () => {
  const result = collectConflictSelection(pending, {})
  assert.deepEqual({ ...result.selection }, {})
  assert.equal(result.selected.length, 0)
  assert.equal(result.remainingPlaylists, 2)
})

test('an independent choice submits while a playlist group is incomplete', () => {
  const result = collectConflictSelection(pending, { 'song:n': 'local', userApis: 'remote' })
  assert.deepEqual({ ...result.selection }, { userApis: 'remote' })
  assert.equal(result.remainingPlaylists, 1)
})

test('all playlist decisions submit together, and missing remote and unknown choices never submit', () => {
  const result = collectConflictSelection(pending, {
    'song:n': 'remote', 'song:o': 'local', 'cookies:tx': 'remote', unexpected: 'local',
  })
  assert.deepEqual({ ...result.selection }, { 'song:n': 'remote', 'song:o': 'local' })
  assert.equal(result.remainingPlaylists, 0)
  assert.equal(result.selected.length, 1)
})

test('playlist apply button shows synchronizing while busy and prevents repeat submits', () => {
  const rows = pending.slice(0, 2)
  const choices = { 'song:n': 'remote', 'song:o': 'local' }
  let picks, hook
  const { default: render } = compile(dialog, {
    ...dialogMocks,
    react: { ...dialogMocks.react, useState: () => [hook++ === 0 ? picks : undefined, () => {}] },
  })
  const calls = []
  for (const locale of ['zh-cn', 'zh-tw']) {
    activeLocale = locale
    const run = (disabled, selected) => {
      picks = { revision: 7, choices: selected }
      hook = 0
      return render({ pending: rows, revision: 7, disabled,
        onApply: (selection, revision) => calls.push([{ ...selection }, revision]) }, null).props
    }
    const incomplete = run(false, { 'song:n': 'remote' })
    assert.equal(incomplete.disabledConfirm, true)
    assert.equal(incomplete.confirmText, translate('setting_sync_webdav_conflict_apply'))
    const ready = run(false, choices)
    assert.equal(ready.disabledConfirm, false)
    assert.equal(ready.confirmText, translate('setting_sync_webdav_conflict_apply'))
    ready.onConfirm()
    const busy = run(true, choices)
    assert.equal(busy.disabledConfirm, true)
    assert.equal(busy.confirmText, translate('setting_sync_webdav_syncing'))
    busy.onConfirm()
    const done = run(false, choices)
    assert.equal(done.disabledConfirm, false)
    assert.equal(done.confirmText, translate('setting_sync_webdav_conflict_apply'))
  }
  assert.deepEqual(calls, [[choices, 7], [choices, 7]])
})

test('each new WebDAV label is available in both UI locales', () => {
  const ui = dialog + presentation + readFileSync(new URL('index.tsx', screen), 'utf8') + readFileSync(new URL('WebDAVIgnoreList.tsx', screen), 'utf8')
  const keys = [...new Set([...ui.matchAll(/['"](setting_sync_webdav_[a-z_]+)['"]/g)].map((match) => match[1]))]
  assert(keys.length > 20)
  for (const locale of ['zh-cn', 'zh-tw']) {
    const messages = JSON.parse(readFileSync(new URL(`../../src/lang/${locale}.json`, import.meta.url), 'utf8'))
    for (const key of keys) assert(messages[key], `${locale}: missing ${key}`)
  }
})


const getText = node => {
  if (Array.isArray(node)) return node.flatMap(getText)
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  if (!node || typeof node !== 'object') return []
  return getText(node.props?.children)
}
const resources = (resourceCount, themeCount, fields = [], examples = []) => ({ kind: 'resources', resourceCount, themeCount, fields, examples })
const sources = (count, examples) => ({ kind: 'sources', count, examples })
const settingRows = [
  { id: 'settings:common.drawerLayoutPosition', group: 'settings', title: '系统设置 · common.drawerLayoutPosition', local: 'left', remote: 'right' },
  { id: 'settings:common.hideStatusBar', group: 'settings', title: '系统设置 · common.hideStatusBar', local: 'true', remote: 'false' },
  { id: 'settings:common.shareType', group: 'settings', title: '系统设置 · common.shareType', local: 'system', remote: 'clipboard' },
  { id: 'themes', title: '主题', local: resources(0, 0, [{ key: 'theme.id', value: 'editorial' }, { key: 'common.isAutoTheme', value: 'true' }]), remote: resources(0) },
  { id: 'cookies:tx', title: 'QQ', local: 'A', remote: 'B' },
]
test('3 groups, one localized heading per group, all settings preserve raw decision ids', () => {
  const { groups } = collectConflictSelection(settingRows, {})
  assert.equal(groups.size, 3)
  for (const locale of ['zh-cn', 'zh-tw']) {
    activeLocale = locale
    const displayed = getText(mod.exports.default({ pending: settingRows, revision: 2, disabled: false, onApply() {} }, null))
    assert.equal(displayed.filter(v => v === lang[locale].setting_sync_webdav_system_settings).length, 1)
    assert(displayed.includes(lang[locale].setting_basic_drawer_layout_position))
    assert(displayed.includes(lang[locale].setting_basic_drawer_layout_position_left))
    assert(displayed.includes(lang[locale].setting_sync_webdav_value_enabled))
    assert(displayed.includes(lang[locale].setting_basic_share_type_system))
    assert(displayed.some(v => v.includes('暖陶晨光')))
    assert(!displayed.some(v => /common\.(drawerLayoutPosition|hideStatusBar|shareType|isAutoTheme)/.test(v)))
  }
  const partial = collectConflictSelection(settingRows, { 'settings:common.drawerLayoutPosition': 'local', themes: 'remote' })
  assert.deepEqual({ ...partial.selection }, { 'settings:common.drawerLayoutPosition': 'local', themes: 'remote' })
  assert.equal(partial.selected.find(item => item.key === 'settings').count, 1)
  const all = collectConflictSelection(settingRows, { 'settings:common.drawerLayoutPosition': 'local', 'settings:common.hideStatusBar': 'remote', 'settings:common.shareType': 'remote' })
  assert.deepEqual({ ...all.selection }, { 'settings:common.drawerLayoutPosition': 'local', 'settings:common.hideStatusBar': 'remote', 'settings:common.shareType': 'remote' })
})
test('profile configuration, player style and sound quality are independent rows', () => {
  const ids = ['settings:playDetail.profiles', 'settings:playDetail.style.newUI', 'settings:player.playQuality']
  const rows = ids.map(id => ({ id, group:'settings', title:'', local:'L', remote:'R' }))
  for (const id of ids) assert.deepEqual({...collectConflictSelection(rows,{[id]:'remote'}).selection},{[id]:'remote'})
})
test('structured whole-theme summaries stay concise without an expand control', () => {
  const fields = ['theme.id', 'theme.lightId', 'theme.fontShadow', 'theme.gradientBg', 'theme.sectionOpacity']
    .map((key, i) => ({ key, value: ['editorial', 'editorial', 'true', 'false', '40'][i] }))
  const pending = [{ id: 'themes', title: '主题', local: resources(2, 1, fields, ['fonts/a.ttf · 2a2a2a2a']),
    remote: resources(0, undefined, fields.map(({ key }) => ({ key, value: '未设置' }))) }]
  for (const locale of ['zh-cn', 'zh-tw']) {
    activeLocale = locale
    const tree = mod.exports.default({ pending, revision: 3, disabled: false, onApply() {} }, null)
    const displayed = getText(tree)
    assert(displayed.some(v => v.includes('暖陶晨光')))
    assert(displayed.some(v => v.includes(translate('setting_sync_webdav_setting_differences', { count: 5 }))))
    assert(!displayed.some(v => /theme\.(?:gradientBg|sectionOpacity|fontShadow)/.test(v)))
    assert(!displayed.includes(translate('setting_sync_webdav_conflict_expand')))
    assert.equal(tree.props.width, '88%')
    assert(tree.props.children.props.style.paddingLeft > 0)
    assert(tree.props.children.props.style.paddingRight > tree.props.children.props.style.paddingLeft)
    viewportWidth = 1000
    assert.equal(mod.exports.default({ pending, revision: 3, disabled: false, onApply() {} }, null).props.width, '42%')
    viewportWidth = 390
  }
})

test('compact whole-group examples exclude identical prefixes that hide actual differences', () => {
  const left = resources(0, 2, [], ['A · ebf7efe9', 'B · 深空 · 8f233a0e'])
  const right = resources(0, 2, [], ['A · ebf7efe9', 'B · 深空 · 272bb19a'])
  const leftSummary = format.formatConflictValue('themes', left, translate, {}, right)
  const rightSummary = format.formatConflictValue('themes', right, translate, {}, left)
  assert(leftSummary.includes('B · 深空 · 8f233a0e') && rightSummary.includes('B · 深空 · 272bb19a'))
  assert(!leftSummary.includes('A · ebf7efe9'))
  const lSources = sources(3, ['A (id1)', 'B (id2)', '峪溪 · 沉音 (id3)'])
  const rSources = sources(3, ['A (id1)', 'B (id2)', 'Alpha · 音源 (id4)'])
  for (const locale of ['zh-cn', 'zh-tw']) {
    activeLocale = locale
    const l = format.formatConflictValue('userApis', lSources, translate, {}, rSources)
    const r = format.formatConflictValue('userApis', rSources, translate, {}, lSources)
    assert.equal(l, translate('setting_sync_webdav_value_sources', { count: 3 }) + ' · 峪溪 · 沉音 (id3)')
    assert.equal(r, translate('setting_sync_webdav_value_sources', { count: 3 }) + ' · Alpha · 音源 (id4)')
  }
})

test('configuration and conflict processing share the borderless action row', () => {
  const source = readFileSync(new URL('index.tsx', screen), 'utf8')
  const row = readFileSync(new URL('ProgressRow.tsx', screen), 'utf8')
  assert.match(source, /<ProgressRow\s+label=\{t\('setting_sync_webdav_config'\)\}/)
  assert.match(source, /<ProgressRow\s+label=\{pendingGroups/)
  assert.match(row, /<AkButton variant="ghost" size="sm"/)
  assert.doesNotMatch(row, /borderWidth/)
})

test('settings use translated enum values, keep literal account name and custom file naming values', () => {
  activeLocale = 'zh-tw'
  assert.equal(format.formatSettingValue('player.togglePlayMethod', 'singleLoop', translate), lang['zh-tw'].play_single_loop)
  assert.equal(format.formatSettingValue('player.togglePlayMethod', 'random', translate), lang['zh-tw'].play_list_random)
  assert.equal(format.formatSettingValue('common.shareType', 'clipboard', translate), lang['zh-tw'].setting_basic_share_type_clipboard)
  assert.equal(format.formatSettingValue('my_page.localUserName', 'true', translate), 'true')
  assert.equal(format.formatSettingValue('download.fileName', '歌名 - 歌手', translate), lang['zh-tw'].setting_download_filename_format_1)
})
test('WebDAV toggle uses AkSwitch and LX address precedes the LX switch', () => {
  const sync = readFileSync(new URL('index.tsx', screen), 'utf8')
  const lx = readFileSync(new URL('IsEnable.tsx', screen), 'utf8')
  assert.match(sync, /<AkSwitch value=\{isAutoSync\}/)
  assert.doesNotMatch(sync, /<Switch /)
  assert.match(sync, /title=\{t\('setting_sync_webdav'\)\} index="02"/)
  assert.doesNotMatch(sync, /setting_sync_webdav_sync_scope_hint/)
  assert.match(sync, /sectionId="data_sync_service"/)
  const host = lx.indexOf('<AkField')
  const history = lx.indexOf('<History')
  const toggle = lx.indexOf('<AkSwitch')
  assert(host > 0 && host < history && history < toggle)
})


test('conflicts share existing playback labels and distinguish mode from per-platform quality', () => {
  activeLocale = 'zh-tw'
  assert.equal(format.formatSettingValue('player.playQuality', 'atmos_plus', translate), sharedLabels.getPlaybackQualityLabel('atmos_plus'))
  assert.equal(format.formatSettingValue('player.togglePlayMethod', 'singleLoop', translate), translate(sharedLabels.PLAY_MODE_LABELS.singleLoop))
  assert.equal(format.formatSettingValue('player.failureStrategy', '["lowerQuality","playNext"]', translate),
    [translate(sharedLabels.FAILURE_STRATEGY_LABELS.lowerQuality), translate(sharedLabels.FAILURE_STRATEGY_LABELS.playNext)].join(' · '))
  assert.equal(format.formatSettingValue('common.langId', 'zh_tw', translate), sharedLabels.langList.find(({ locale }) => locale === 'zh_tw').name)
  assert.equal(format.formatSettingValue('common.langId', 'null', translate), sharedLabels.langList[0].name)
  assert.equal(format.rowTitle('settings', 'settings:player.playQualityMode', '', translate), lang['zh-tw'].setting_quality_mode_play)
  assert.equal(format.rowTitle('settings', 'settings:player.playQualityBySource', '', translate), lang['zh-tw'].setting_quality_platform_play)
  assert.notEqual(lang['zh-tw'].setting_quality_mode_play, lang['zh-tw'].setting_quality_platform_play)
})

test('legacy saved source, theme and image summaries remain original opaque text', () => {
  for (const [id, old] of [
    ['userApis', '1 个音源 · Alpha · 音源 (11111111)'],
    ['themes', '0 个资源 · 1 个主题 · theme.id：editorial'],
    ['images', '1 个资源 · backgrounds/img · 12345678'],
  ]) assert.equal(format.formatConflictValue(id, old, translate), old)
})

test('theme pack and scalar controls share one group, localized states and immutable IDs', () => {
  const rows = [
    { id:'themes:theme.bottomPlayerBgOpacity', group:'themes', title:'raw', local:'50', remote:'80' },
    { id:'themes:darkMode', group:'themes', title:'raw', local:'system', remote:'dark' },
    { id:'themes:pack', group:'themes', title:'raw', local:{ kind:'resources', resourceCount:1, themeCount:2,
      fields:[{ key:'theme.id',value:'editorial' }], examples:['Same · theme · abc12345'] },
      remote:{ kind:'resources', resourceCount:0, themeCount:1, fields:[{ key:'theme.id',value:'black' }],
        examples:['Other · theme · def12345'] } },
  ]
  for (const locale of ['zh-cn','zh-tw']) {
    activeLocale=locale
    const shown=getText(mod.exports.default({pending:rows,revision:4,disabled:false,onApply(){}},null))
    assert.equal(shown.filter(item=>item===translate('setting_backup_option_themes')).length,1)
    assert(shown.includes(translate('setting_sync_webdav_theme_pack')))
    assert(shown.includes(translate('setting_sync_webdav_dark_mode')))
    assert(shown.includes(translate('setting_sync_webdav_mode_system')))
    assert(shown.includes(translate('setting_sync_webdav_mode_dark')))
    assert(shown.includes('50%'))
    assert(shown.some(text=>text.includes('Same · theme · abc12345')))
    assert(!shown.includes(translate('setting_sync_webdav_conflict_expand')))
  }
  const choices={'themes:theme.bottomPlayerBgOpacity':'remote','themes:darkMode':'local','themes:pack':'remote'}
  assert.deepEqual({...collectConflictSelection(rows,choices).selection},choices)
  assert.deepEqual({...collectConflictSelection(rows,{'themes:pack':'remote'}).selection},{'themes:pack':'remote'})
})

test('ignore buttons exist only on logical settings and theme rows and use stable IDs, not display text', async () => {
  const rows=[
    {id:'settings:player.playQuality',group:'settings',title:'alias',local:'flac',remote:'320k'},
    {id:'themes:pack',group:'themes',title:'alias',local:resources(0,0),remote:resources(0,1)},
    {id:'themes:darkMode',group:'themes',title:'alias',local:'dark',remote:'light'},
    ...pending,
  ]
  const calls=[]
  const walk=node=>Array.isArray(node)?node.flatMap(walk):node&&typeof node==='object'?[node,...walk(node.props?.children)]:[]
  for (const locale of ['zh-cn','zh-tw']) {
    activeLocale=locale
    const tree=mod.exports.default({pending:rows,revision:42,disabled:false,onApply(){},onIgnore:async(id,revision)=>{
      calls.push([id,revision]);return {revision:43,preserve:true,remaining:rows.filter(row=>row.id!==id).map(row=>row.id)}
    }},null)
    const buttons=walk(tree).filter(node=>node.type==='AkButton'&&node.props.children===translate('setting_sync_webdav_ignore'))
    assert.equal(buttons.length,3)
    assert(buttons.every(button=>button.props.variant==='ghost'))
    for (const button of buttons) await button.props.onPress()
  }
  assert.deepEqual(calls,Array.from({length:2},()=>[
    ['settings:player.playQuality',42],['themes:pack',42],['themes:darkMode',42],
  ]).flat())
  const source=readFileSync(new URL('index.tsx',screen),'utf8')
  assert(source.indexOf('setting_sync_webdav_ignored_count')>source.indexOf('<CheckGrid'))
  assert(source.indexOf('setting_sync_webdav_ignored_count')<source.indexOf("label={t('setting_sync_webdav_auto')}"))
  assert.match(source,/showConfirm=\{false\}/)
})

test('playlist whole-group summary uses existing localized names and separates all three counts', () => {
  const counts = { kind: 'playlists', defaultCount: 1, loveCount: 26, userListCount: 0, userTrackCount: 0 }
  for (const locale of ['zh-cn', 'zh-tw']) {
    activeLocale = locale
    assert.equal(format.formatConflictValue('lists', counts, translate), [
      translate('list_name_default') + '：1 首',
      translate('list_name_love') + '：26 首',
      translate('my_page_tab_created') + '：' + translate('my_page_count_lists', { num: 0 }) + ' / 0 首',
    ].join('\n'))
    assert.equal(format.formatConflictValue('lists', '旧摘要', translate), '旧摘要')
  }
})


test('initial playlist conflicts are titled using the existing locale and must all be selected together', () => {
  for (const locale of ['zh-cn', 'zh-tw']) {
    activeLocale = locale
    assert.equal(format.rowTitle('lists', 'lists:initial:default', '试听列表', translate), translate('list_name_default'))
    assert.equal(format.rowTitle('lists', 'lists:initial:love', '我的收藏', translate), translate('list_name_love'))
    assert.equal(format.rowTitle('lists', 'lists:initial:order', '歌单目录', translate), translate('setting_sync_webdav_playlist_order'))
  }
  const rows = ['lists:initial:default', 'lists:initial:love', 'lists:initial:user'].map(id => ({ id, group: 'lists', title: 'list', local: 'L', remote: 'R' }))
  assert.equal(collectConflictSelection(rows, { [rows[0].id]: 'local' }).selected.length, 0)
  assert.equal(collectConflictSelection(rows, Object.fromEntries(rows.map(row => [row.id, 'remote']))).selected.length, 1)
})

test('unknown setting and removed translation both fall back to the actual setting key',()=>{
  assert.equal(format.rowTitle('settings','settings:future.setting','',()=>''),'future.setting')
  assert.equal(format.rowTitle('settings','settings:player.playQuality','',()=>''),'player.playQuality')
})

test('ignore manager renders localized groups, searches, filters and keeps the profile shadow read-only', () => {
  const ids = ['settings:player.playQuality', 'settings:playDetail.profiles', 'settings:playDetail.style.coverRadius', 'themes:darkMode', 'themes:pack']
  let state = ['', false], nextHook = 0
  const { default: render } = compile(readFileSync(new URL('WebDAVIgnoreList.tsx', screen), 'utf8'), {
    ...dialogMocks,
    react: { memo: fn => fn, useMemo: fn => fn(), useState: initial => {
      const index = nextHook++
      return [state[index] ?? initial, value => { state[index] = typeof value === 'function' ? value(state[index]) : value }]
    }},
    '@/core/sync/syncHelpers': { getWebDAVIgnoreItems: () => ids },
    '@/core/playDetailProfile': { playDetailProfileShadowKeys: new Set(['playDetail.style.coverRadius']) },
    '@/components/common/Input': { default: 'Input', __esModule: true },
    '../../prts/AkCheck': { default: 'AkCheck', __esModule: true },
  })
  const calls = []
  const walk = node => Array.isArray(node) ? node.flatMap(walk) : node && typeof node === 'object' ? [node, ...walk(node.props?.children)] : []
  const show = (ignored = [], disabled = false) => {
    nextHook = 0
    return walk(render({ ignored, disabled, onChange: (...args) => calls.push(args) }))
  }
  for (const locale of ['zh-cn','zh-tw']) {
    activeLocale = locale
    state = ['', false]
    let nodes = show(['settings:playDetail.profiles'])
    const searchWrapper = nodes.find(node => node.type === 'View' && walk(node.props.children).some(child => child.type === 'Input') && node.props.style?.borderWidth)
    assert.equal(searchWrapper?.props.style.height, 40)
    let checks = nodes.filter(node => node.type === 'AkCheck')
    assert.equal(checks.length, 6)
    assert.equal(checks[1].props.value, false)
    assert.equal(checks[2].props.value, true)
    assert.equal(checks[3].props.value, true)
    assert.equal(checks[3].props.disabled, true)
    assert(nodes.some(node => node.type === 'Text' && node.props.children === translate('setting_sync_webdav_ignore_profile')))
    checks[1].props.onChange(true)
    const qualityLabel = format.rowTitle('settings', ids[0], ids[0], translate)
    nodes.find(node => node.type === 'Input').props.onChangeText('  ' + qualityLabel + '  ')
    nodes = show()
    assert.equal(nodes.filter(node => node.type === 'AkCheck').length, 2)
    nodes.find(node => node.type === 'Input').props.onChangeText('')
    nodes = show(['settings:player.playQuality'])
    nodes.filter(node => node.type === 'AkCheck')[0].props.onChange(true)
    nodes = show(['settings:player.playQuality'])
    checks = nodes.filter(node => node.type === 'AkCheck')
    assert.equal(checks.length, 2)
    assert.equal(checks[1].props.value, true)
    checks[1].props.onChange(false)
    nodes = show([])
    assert.equal(nodes.filter(node => node.type === 'AkCheck').length, 1)
    assert(nodes.some(node => node.type === 'Text' && node.props.children === translate('setting_sync_webdav_ignore_empty')))
    state = ['', false]
    assert(show([], true).filter(node => node.type === 'AkCheck').slice(1).every(node => node.props.disabled))
  }
  assert.deepEqual(calls, Array.from({length: 2}, () => [[ids[0], true], [ids[0], false]]).flat())
})

test('individual playlist selections are submitted only after all conflicts of that playlist are chosen', () => {
  const rows = [
    { id: 'a-name', group: 'lists', title: 'Name', playlistUnit: 'user:a', playlistTitle: 'A', local: 'L', remote: 'R' },
    { id: 'a-order', group: 'lists', title: 'Order', playlistUnit: 'user:a', playlistTitle: 'A', local: 'L', remote: 'R' },
    { id: 'b-name', group: 'lists', title: 'Name', playlistUnit: 'user:b', playlistTitle: 'B', local: 'L', remote: 'R' },
    { id: 'dir', group: 'lists', title: 'Directory', playlistUnit: 'directory', playlistTitle: 'Directory', local: 'L', remote: 'R' },
  ]
  const result = collectConflictSelection(rows, { 'a-name': 'local', 'b-name': 'remote', dir: 'local' })
  assert.deepEqual({...result.selection}, { 'b-name': 'remote', dir: 'local' })
  assert.deepEqual(JSON.parse(JSON.stringify(result.selected)), [{ key: 'lists:user:b', title: 'B' }, { key: 'lists:directory', title: 'Directory' }])
  assert.equal(result.groups.size, 3)
  assert.equal(result.remainingPlaylists, 1)
  const complete = collectConflictSelection(rows, { 'a-name': 'local', 'a-order': 'remote' })
  assert.deepEqual({...complete.selection}, { 'a-name': 'local', 'a-order': 'remote' })
  assert.equal(complete.remainingPlaylists, 2)
  for (const locale of ['zh-cn', 'zh-tw']) {
    activeLocale = locale
    assert.equal(format.groupTitle('lists:default', '试听列表', translate), translate('list_name_default'))
    assert.equal(format.groupTitle('lists:love', '我的收藏', translate), translate('list_name_love'))
    assert.equal(format.groupTitle('lists:directory', '歌单目录', translate), translate('setting_sync_webdav_playlist_order'))
  }
})
