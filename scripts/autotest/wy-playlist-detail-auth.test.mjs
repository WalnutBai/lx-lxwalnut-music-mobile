import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const load = (path, mocks = {}) => {
  const exports = {}
  const source = readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
  const script = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  runInNewContext(script, { exports, require: key => {
    assert.ok(Object.hasOwn(mocks, key), key)
    return mocks[key]
  }, console: { log() {}, warn() {} } })
  return exports
}

const cookie = load('src/utils/cookie.ts')
const utils = load('src/utils/musicSdk/wy/utils/index.js', { '../../../request': {}, './crypto': {} })
const fixture = (cookieInSettings, { response = {}, failPrimary = false } = {}) => {
  const calls = []
  const detail = load('src/utils/musicSdk/wy/songList.js', {
    './utils/crypto': { weapi: value => value, linuxapi: value => value },
    '../../request': { httpFetch(url, options) {
      calls.push({ url, options })
      const defaultResponse = {
        statusCode: 200,
        body: { code: 200, playlist: { name: 'Private test', creator: { nickname: 'Fake' }, trackIds: [{ id: 7 }] } },
      }
      return { promise: Promise.resolve(failPrimary && calls.length === 1
        ? { statusCode: 502 }
        : { ...defaultResponse, ...response }) }
    } },
    '../../index': { formatPlayCount: x => x },
    './musicDetail': { getList: async ids => ({ list: ids }) },
    './utils/index': utils,
    '../utils': {},
    '@/store/setting/state': { setting: { 'common.wy_cookie': cookieInSettings } },
    '@/utils/cookie': cookie,
  }).default
  return { detail, calls }
}

test('NetEase private playlist detail uses the latest login pair and the matching CSRF token', async () => {
  const migrated = cookie.normalizeWyCookie(
    'Cookie: MUSIC_U=fake-old; __csrf=old; os=android; MUSIC_U=fake-current; __csrf=current'
  )
  const q = fixture(migrated)
  const result = await q.detail.getListDetail('123', 1)
  assert.equal(result.total, 1)
  assert.equal(q.calls.length, 1)
  const { options } = q.calls[0]
  assert.equal(options.headers.cookie, 'MUSIC_U=fake-current; __csrf=current; os=android')
  assert.equal(options.form.csrf_token, 'current')
  assert.equal(options.credentials, 'omit')
})

test('An explicit link credential stays isolated and a denied private playlist is not retried anonymously', async () => {
  const q = fixture('MUSIC_U=fake-account; __csrf=account', {
    response: { body: { code: 401, message: 'private playlist' } },
  })
  await assert.rejects(() => q.detail.getListDetail('123###fake-explicit', 1), /private playlist/)
  assert.equal(q.calls.length, 1)
  assert.equal(q.calls[0].options.headers.cookie, 'MUSIC_U=fake-explicit')
  assert.equal(q.calls[0].options.form.csrf_token, '')
  assert.equal(q.calls[0].options.credentials, 'omit')
})

test('NetEase public playlist requests keep anonymous mode on the main and fallback routes', async () => {
  const q = fixture('', { failPrimary: true })
  await q.detail.getListDetail('123', 1)
  assert.equal(q.calls.length, 2)
  for (const { options } of q.calls) {
    assert.equal(options.headers.cookie, undefined)
    assert.equal(options.credentials, 'omit')
  }
})

test('NetEase detail falls back to the legacy CSRF field when the new field is absent', async () => {
  const q = fixture('MUSIC_U=fake-account; _csrf=legacy')
  await q.detail.getListDetail('123', 1)
  const { options } = q.calls[0]
  assert.equal(options.headers.cookie, 'MUSIC_U=fake-account; _csrf=legacy')
  assert.equal(options.form.csrf_token, 'legacy')
})
