import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const screen = new URL('../../src/screens/Home/Views/Setting/settings/Sync/', import.meta.url)
const dialog = readFileSync(new URL('WebDAVConflictDialog.tsx', screen), 'utf8')
const mod = { exports: {} }
vm.runInNewContext(ts.transpileModule(dialog, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, {
  module: mod,
  exports: mod.exports,
  require: (name) => name === 'react' ? { forwardRef: (render) => render } : {},
})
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

test('each new WebDAV label is available in both UI locales', () => {
  const ui = dialog + readFileSync(new URL('index.tsx', screen), 'utf8')
  const keys = [...new Set([...ui.matchAll(/['"](setting_sync_webdav_[a-z_]+)['"]/g)].map((match) => match[1]))]
  assert(keys.length > 20)
  for (const locale of ['zh-cn', 'zh-tw']) {
    const messages = JSON.parse(readFileSync(new URL(`../../src/lang/${locale}.json`, import.meta.url), 'utf8'))
    for (const key of keys) assert(messages[key], `${locale}: missing ${key}`)
  }
})
