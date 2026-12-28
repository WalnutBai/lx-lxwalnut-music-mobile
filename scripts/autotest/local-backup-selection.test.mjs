import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const load = (path, mocks = {}, globals = {}) => {
  const compiled = ts.transpileModule(readFileSync(new URL('../../' + path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, reportDiagnostics: true,
  })
  assert.deepEqual(compiled.diagnostics, [])
  const mod = { exports: {} }
  new Function('require', 'exports', 'module', 'global', compiled.outputText)(name => {
    assert.ok(Object.hasOwn(mocks, name), 'Missing mock ' + name)
    return mocks[name]
  }, mod.exports, mod, globals)
  return mod.exports
}
const zip = load('src/theme/themes/zipUtils.ts')
const format = load('src/core/sync/localBackupFormat.ts', { '@/theme/themes/zipUtils': zip })
const sources = { list: [{ id: 'user_api_fixture' }], scripts: { user_api_fixture: 'fixture' } }
const backup = { selection: { settings: true }, settings: {}, userApis: sources }

const importFiles = async (data, order, requested = true) => {
  const files = {
    'themes.zip': zip.createZip([{ name: 'themes.json', data: JSON.stringify({
      type: 'local_backup_part_v1', part: 'themes', lastModified: 1,
      data: { selection: { themes: true }, themesData: [] },
    }) }]),
    'images.zip': zip.createZip([{ name: 'manifest.json', data: JSON.stringify({
      type: 'local_backup_part_v1', part: 'images', lastModified: 1,
      data: { selection: { images: true } },
    }) }]),
  }
  const calls = []
  let finished
  const done = new Promise(resolve => { finished = resolve })
  const api = load('src/screens/Home/Views/Setting/settings/Backup/actions.ts', {
    '@/config/constant': {}, '@/core/list': {}, '@/utils': {}, '@/store/list/state': {},
    '@/core/sync/syncHelpers': { restoreBackupData: async (data, selection) => {
      calls.push({ data, selection }); finished()
    } },
    '@/core/sync/localBackupFormat': format,
    '@/utils/log': { log: { error: error => assert.fail(error) } },
    '@/utils/fs': { readFileAsBase64: async path => files[path] },
    '@/utils/tools': { confirmDialog: async () => true,
      handleReadFile: async () => ({ type: 'allData_v3', data }), toast() {} },
  }, { i18n: { t: key => key } })
  api.handleImportList(order, { settings: true, userApis: requested, themes: true, images: true })
  let timer
  try {
    await Promise.race([done, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Import did not reach restore')), 1000)
    })])
  } finally { clearTimeout(timer) }
  assert.equal(calls.length, 1)
  return calls[0]
}

test('legacy single and three-file backups keep sources selected in either file order', async () => {
  for (const paths of [
    ['lx_backup.lxmc'],
    ['lx_backup.lxmc', 'themes.zip', 'images.zip'],
    ['themes.zip', 'images.zip', 'lx_backup.lxmc'],
    ['themes.zip', 'lx_backup.lxmc', 'images.zip'],
  ]) {
    const result = await importFiles(backup, paths)
    assert.equal(result.selection.userApis, true)
    assert.deepEqual(result.data.userApis, sources)
  }
})

test('multi-file import respects explicit no-sources, missing source data, and unchecked current selection', async () => {
  const paths = ['themes.zip', 'lx_backup.lxmc', 'images.zip']
  for (const [data, requested] of [
    [{ ...backup, selection: { settings: true, userApis: false } }, true],
    [{ selection: { settings: true }, settings: {} }, true],
    [backup, false],
  ]) {
    const result = await importFiles(data, paths, requested)
    assert.equal(result.selection.userApis, false)
  }
})

test('new multi-file backup with independently selected sources restores them without settings', async () => {
  const result = await importFiles({ ...backup, selection: { settings: false, userApis: true } },
    ['themes.zip', 'lx_backup.lxmc', 'images.zip'])
  assert.equal(result.selection.settings, false)
  assert.equal(result.selection.userApis, true)
})

const jsx = (type, props) => ({ type, props })
const find = (node, type) => {
  if (Array.isArray(node)) return node.map(child => find(child, type)).find(Boolean)
  if (node?.type === type) return node
  return node?.props && find(node.props.children, type)
}
const renderSelection = async saved => {
  const component = load('src/screens/Home/Views/Setting/settings/Backup/Part.tsx', {
    react: { memo: value => value, useEffect() {}, useRef: () => ({current: null}), useState: value => [value, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { View: 'View' }, '@/lang': { useI18n: () => key => key },
    '@/utils/tools': { toast() {} }, '@/plugins/storage': { getData: async () => saved, saveData: async () => {} },
    '../../prts/useAk': { useAk: () => ({ s: x => x }) },
    '../../prts/AkButton': { default: 'Button', __esModule: true },
    './CheckGrid': { default: 'CheckGrid', __esModule: true },
    './ListImportExport': { default: 'ListImportExport', __esModule: true },
  })
  await Promise.resolve()
  const grid = find(component.default(), 'CheckGrid')
  assert.ok(grid)
  return Object.fromEntries(grid.props.items.map(({ key, value }) => [key, value]))
}
test('legacy saved backup choices inherit settings; new choices remain independent', async () => {
  for (const [saved, expected] of [
    [null, true], [{ settings: false }, false], [{ settings: true }, true],
    [{ settings: false, userApis: true }, true], [{ settings: true, userApis: false }, false],
  ]) {
    const selection = await renderSelection(saved)
    assert.equal(selection.userApis, expected)
    assert.equal(selection.settings, saved?.settings ?? true)
  }
})
