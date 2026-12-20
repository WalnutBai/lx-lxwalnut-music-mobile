import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = readFileSync(new URL('../../src/core/download.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(`${source}\nexport { handleMetadata, retryMetadata }`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
})

const wavHeader = Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'ascii').toString('base64')

const setup = ({ options = {}, header = wavHeader, failures = [], status = {} } = {}) => {
  const calls = []
  const filePath = '/music/file.WAV'
  const task = {
    id: '1', filePath, musicInfo: {
      name: 'Song', alias: 'Alt', singer: 'Artist', meta: { albumName: 'Album' },
    },
    metadataStatus: { tags: 'pending', cover: 'pending', lyric: 'pending', ...status },
  }
  const record = (name) => async (...args) => {
    calls.push([name, ...args])
    if (failures.includes(name)) throw Error(name)
  }

  const mocks = {
    buffer: { Buffer },
    'rn-fetch-blob': { fs: {
      slice: async () => {},
      readFile: async () => header,
      dirs: { CacheDir: '/cache', MusicDir: '/music' },
      writeFile: record('downloadCover'),
    } },
    '@/utils/tools': { toast: (message) => calls.push(['toast', message]) },
    '@/core/music': { getLyricInfo: async () => {
      if (failures.includes('prepareLyric')) throw Error('prepareLyric')
      return { lyric: 'plain', tlyric: '', rlyric: 'roma' }
    } },
    '@/screens/Home/Views/Mylist/MusicList/download/utils': { getFileExtensionFromUrl: () => 'png' },
    '@/screens/Home/Views/Mylist/MusicList/download/lrcTool': { mergeLyrics: (line, _, roma) => [line, roma].filter(Boolean).join(' ') },
    '@/utils/fs': { unlink: record('unlink'), writeFile: record('writeSidecar') },
    '@/utils/localMediaMetadata': {
      writeAllMetadata: record('commit'),
      writeMetadata: record('legacyTags'),
      writePic: record('legacyCover'),
      writeLyric: record('legacyLyrics'),
    },
    '@/store/setting/state': { setting: Object.fromEntries(Object.entries(options).map(([key, value]) => [`download.${key}`, value])) },
    '@/store/download/state': { tasks: [task] },
    '@/store/download/action': { updateTask: (_, value) => Object.assign(task, value) },
    '@/core/music/online': { getPicUrl: async () => 'fixture:///cover.png' },
  }
  const exports = {}
  runInNewContext(outputText, {
    exports,
    require: (name) => mocks[name] ?? {},
    fetch: async () => ({
      headers: { get: (key) => key === 'content-type' ? 'image/png' : '4' },
      ok: true, arrayBuffer: async () => new Uint8Array(4).buffer,
    }),
    console: { log() {}, error() {}, warn() {} },
  })
  return { ...exports, calls, task, filePath }
}

test('plain WAV tags, cover and embedded lyric are passed to one native commit', async () => {
  const { handleMetadata, calls, filePath, task } = setup({ options: {
    writeMetadata: true, writeAlias: true, writePicture: true, writeEmbedLyric: true,
    writeLyric: true, writeRomaLyric: true,
  } })
  await handleMetadata(task, filePath)
  const rows = calls.filter(([event]) => event === 'commit')
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
    ['commit', filePath, { name: 'Song (Alt)', singer: 'Artist', albumName: 'Album' }, '/cache/lx_temp_pic_1.png', 'plain roma'],
  ])
  assert.deepEqual({ ...task.metadataStatus }, { tags: 'success', cover: 'success', lyric: 'success' })
  assert.ok(calls.some(([name, path]) => name === 'writeSidecar' && path === '/music/file.lrc'))
  assert.ok(calls.some(([name, path]) => name === 'unlink' && path === '/cache/lx_temp_pic_1.png'))
})

test('cover-only omits tag fields and never writes a sidecar', async () => {
  const a = setup({ options: { writePicture: true } })
  await a.handleMetadata(a.task, a.filePath)
  const commit = a.calls.find(([name]) => name === 'commit')
  assert.deepEqual({ ...commit[2] }, {})
  assert.equal(commit[4], '')
  assert.equal(a.task.metadataStatus.tags, 'pending')
  assert.ok(!a.calls.some(([name]) => name === 'writeSidecar'))
})

test('sidecar-only never rewrites WAV bytes', async () => {
  const a = setup({ options: { writeLyric: true } })
  await a.handleMetadata(a.task, a.filePath)
  assert.ok(a.calls.some(([name]) => name === 'writeSidecar'))
  assert.ok(!a.calls.some(([name]) => name === 'commit'))
  assert.equal(a.task.metadataStatus.lyric, 'success')
})

test('retry repairs only failed fields via the same single native commit', async () => {
  const a = setup({ options: { writeMetadata: true, writePicture: true, writeEmbedLyric: true },
    status: { tags: 'success', cover: 'fail', lyric: 'success' } })
  await a.retryMetadata(a.task.id)
  const rows = a.calls.filter(([name]) => name === 'commit')
  assert.equal(rows.length, 1)
  assert.deepEqual({ ...rows[0][2] }, {})
  assert.equal(rows[0][4], '')
  assert.deepEqual({ ...a.task.metadataStatus }, { tags: 'success', cover: 'success', lyric: 'success' })
})

test('failed artwork preparation does not report cover success or block good tags', async () => {
  const a = setup({ options: { writeMetadata: true, writePicture: true }, failures: ['downloadCover'] })
  await a.handleMetadata(a.task, a.filePath)
  assert.equal(a.calls.find(([name]) => name === 'commit')[3], '')
  assert.equal(a.task.metadataStatus.cover, 'fail')
  assert.equal(a.task.metadataStatus.tags, 'success')
  assert.ok(a.calls.some(([name, path]) => name === 'unlink' && path === '/cache/lx_temp_pic_1.png'))
})

test('native commit failure marks the attempted embedded fields failed', async () => {
  const a = setup({ options: { writeMetadata: true, writePicture: true, writeEmbedLyric: true },
    failures: ['commit'] })
  await a.handleMetadata(a.task, a.filePath)
  assert.deepEqual({ ...a.task.metadataStatus }, { tags: 'fail', cover: 'fail', lyric: 'fail' })
})
