const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { readFileSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const ts = require('typescript')

const root = process.env.LX_DOWNLOAD_TEST_ROOT || path.resolve(__dirname, '../..')
const load = (file, deps, logs = console, fetchImpl) => {
  const { outputText } = ts.transpileModule(readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  })
  const module = { exports: {} }
  new Function('require', 'exports', 'module', 'console', 'fetch', outputText)(name => {
    assert.ok(Object.hasOwn(deps, name), `Unmocked dependency ${name}`)
    return deps[name]
  }, module.exports, module, logs, fetchImpl)
  return module.exports
}
const toMD5 = input => createHash('md5').update(input).digest('hex')
const existingBytes = Buffer.from('unrelated file from the receiving device')
const downloadBytes = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(16)])
const m4aHeader = Buffer.concat([Buffer.alloc(4), Buffer.from('ftyp'), Buffer.alloc(12)])
const freshLyric = 'synthetic sidecar'
const coverBytes = Buffer.from('synthetic cover contents')
const createMusic = (id, name = 'song', source = 'wy') => ({
  id, source, name, singer: 'artist', interval: null, meta: { albumName: 'album', songId: id },
})
const task = (musicInfo, filePath, options = {}) => ({
  id: toMD5(`${musicInfo.id}-128k-${options.target ?? 'local'}`),
  musicInfo, filePath, localFilePath: filePath, status: 'paused',
  progress: { percent: 0, speed: '', downloaded: 0, total: 0 },
  metadataStatus: { tags: 'pending', lyric: 'pending', cover: 'pending' },
  quality: '128k', fileName: musicInfo.name, createdAt: 0, target: 'local',
  isRemoteSynced: true, ...options,
})

async function fixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lx-download-import-'))
  const cacheDir = path.join(directory, 'cache')
  const musicDir = path.join(directory, 'music')
  await fs.mkdir(cacheDir)
  await fs.mkdir(musicDir)
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const safePath = p => {
    assert.ok(path.resolve(p).startsWith(directory + path.sep), `unexpected path: ${p}`)
    return p
  }
  const exists = p => fs.stat(safePath(p)).then(() => true, error => {
    if (error.code === 'ENOENT') return false
    throw error
  })
  const state = { tasks: [] }
  const deleted = [], requested = [], written = [], uploads = [], toasts = [], errors = [], coverWrites = [], confirmations = []
  let stored = []
  const normalize = load('src/utils/data/download.ts', {
    '@/plugins/storage': { getData: async () => stored, saveData: async (_, value) => { stored = value } },
    '@/config/constant': { storageDataPrefix: { downloadList: 'downloadList' } },
  })
  const updateTask = (id, fields) => {
    const record = state.tasks.find(task => task.id === id)
    if (record) Object.assign(record, fields)
  }
  const action = {
    addTask: task => state.tasks.unshift(task),
    updateTask,
    updateTasksStatus: (ids, fields) => ids.forEach(id => updateTask(id, fields)),
    removeTask: id => { state.tasks = state.tasks.filter(t => t.id !== id) },
    removeTasks: ids => { state.tasks = state.tasks.filter(t => !ids.includes(t.id)) },
  }
  const blob = {
    fs: {
      dirs: { CacheDir: cacheDir, MusicDir: musicDir },
      exists,
      slice: async (src, dest, start, end) => fs.writeFile(safePath(dest), (await fs.readFile(safePath(src))).subarray(start, end)),
      readFile: (p, encoding) => fs.readFile(safePath(p), encoding),
      mv: (src, dest) => fs.rename(safePath(src), safePath(dest)),
      cp: (src, dest) => fs.copyFile(safePath(src), safePath(dest)),
      writeFile: (p, body, enc) => fs.writeFile(safePath(p), body, enc),
      scanFile: async () => {},
    },
    config: ({ path }) => ({ fetch: () => {
      written.push(path)
      const transfer = fs.writeFile(safePath(path), options.body ?? downloadBytes).then(() => ({ path: () => path }))
      transfer.progress = () => transfer
      return transfer
    } }),
  }
  const api = load('src/core/download.ts', {
    'rn-fetch-blob': blob,
    buffer: { Buffer },
    '@/utils/tools': { toMD5, toast: msg => toasts.push(msg), requestStoragePermission: async () => {}, confirmDialog: async args => { confirmations.push(args); return options.confirm ?? true } },
    '@/core/music': {
      getMusicUrl: async ({ musicInfo }) => { requested.push(musicInfo.id); return options.url ?? 'https://example.invalid/song.mp3' },
      getLyricInfo: async () => ({ lyric: freshLyric }),
    },
    '@/core/music/urlValidator': {},
    '@/screens/Home/Views/Mylist/MusicList/download/utils': {
      getFileExtension: () => 'mp3',
      getFileExtensionFromUrl: url => /\.([a-z0-9]+)$/.exec(url)?.[1],
      extractAudioExtensionFromUrl: url => /\.([a-z0-9]+)$/.exec(url)?.[1],
    },
    '@/screens/Home/Views/Mylist/MusicList/download/lrcTool': { mergeLyrics: lyric => lyric },
    '@/utils/fs': {
      existsFile: exists,
      unlink: async p => { deleted.push(p); await fs.unlink(safePath(p)) },
      writeFile: (p, content) => fs.writeFile(safePath(p), content),
    },
    '@/utils/localMediaMetadata': {
      writePic: async (audioPath, coverPath) => {
        assert.ok(await exists(audioPath))
        coverWrites.push({ path: coverPath, bytes: await fs.readFile(safePath(coverPath)) })
      },
    },
    '@/store/setting/state': { setting: {
      'download.path': musicDir,
      'download.fileName': '歌名',
      'download.concurrentCount': 1,
      'download.writeLyric': options.writeLyric,
      'download.writePicture': options.writePicture,
    } },
    '@/store/download/state': state,
    '@/store/download/action': action,
    '@/utils': { filterFileName: s => s, sizeFormate: v => String(v) },
    '@/core/music/utils': {},
    '@/core/music/online': { getPicUrl: async () => 'https://example.invalid/cover.jpg' },
    '@/utils/musicSdk/wy': {},
    '@/utils/musicSdk/bilibili': {},
    '@/core/oneDrive/drive': {},
    '@/core/oneDrive/auth': {},
    '@/utils/webdav': {
      isWebDavConfigured: () => true,
      uploadWebDavFile: async ({ localPath }) => {
        uploads.push({ localPath, bytes: await fs.readFile(safePath(localPath)) })
        return { remotePath: '/test' }
      },
    },
  }, { log() {}, warn() {}, error(...args) { errors.push(args) } }, async () => ({
    ok: true,
    headers: { get: key => key === 'content-type' ? 'image/jpeg' : String(coverBytes.length) },
    arrayBuffer: async () => Uint8Array.from(coverBytes).buffer,
  }))
  const until = async predicate => {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.fail('task did not settle: ' + JSON.stringify({ tasks: state.tasks, errors }))
  }
  const plant = async (dir, name) => {
    const p = path.join(dir, name)
    await fs.writeFile(safePath(p), existingBytes)
    return p
  }
  const preserved = async p => assert.deepEqual(await fs.readFile(safePath(p)), existingBytes)
  return { api, normalize, state, stored: value => { stored = value }, musicDir, cacheDir, until, plant, preserved, deleted, requested, written, uploads, toasts, errors, coverWrites, confirmations }
}

test('D01 import and restart discard foreign task paths, keep local records and metadata', async t => {
  const f = await fixture(t)
  const foreignPath = await f.plant(f.musicDir, 'song.mp3')
  const imported = task({ ...createMusic('local', 'local', 'local'), meta: { filePath: foreignPath, albumName: 'album' } }, foreignPath,
    { remotePath: '/old/cloud/file', remoteUrl: 'https://example.invalid/file' })
  const original = task(createMusic('local-owner'), foreignPath, { isRemoteSynced: false, status: 'completed' })
  const normalized = f.normalize.normalizeRemoteSyncedDownloadTasks([imported])[0]
  assert.equal(normalized.isRemoteSynced, true)
  for (const row of [normalized, ...(f.stored([imported, original]), await f.normalize.getDownloadTasks()).slice(0, 1)]) {
    assert.equal(row.filePath, '')
    assert.equal(row.localFilePath, undefined)
    assert.equal(row.remotePath, undefined)
    assert.equal(row.remoteUrl, undefined)
    assert.equal(row.musicInfo.meta.filePath, '')
    assert.equal(row.musicInfo.meta.albumName, 'album')
  }
  assert.equal((await f.normalize.getDownloadTasks())[1].filePath, foreignPath)
  assert.equal(imported.filePath, foreignPath)
  await f.preserved(foreignPath)
})

test('D01 batch and direct resume do not start imported paused/error records', async t => {
  const f = await fixture(t)
  const p = await f.plant(f.musicDir, 'paused.mp3')
  const q = await f.plant(f.musicDir, 'error.mp3')
  const a = task(createMusic('p'), p), b = task(createMusic('q'), q, { status: 'error' })
  f.state.tasks = [a, b] // simulate legacy in-memory records before any cleanup
  await f.api.resumeTask(a.id)
  f.api.resumeAllTasks()
  assert.equal(a.status, 'paused')
  assert.equal(b.status, 'error')
  assert.deepEqual(f.requested, [])
  assert.deepEqual(f.written, [])
  assert.deepEqual(f.deleted, [])
  await f.preserved(p)
  await f.preserved(q)
})

test('D01 clear and remove delete imported records only; real pending local file still cleaned', async t => {
  const f = await fixture(t)
  const aPath = await f.plant(f.musicDir, 'imported-a.mp3')
  const bPath = await f.plant(f.musicDir, 'imported-b.mp3')
  const localPath = await f.plant(f.musicDir, 'owned.mp3')
  const a = task(createMusic('a'), aPath)
  const b = task(createMusic('b'), bPath)
  const local = task(createMusic('own'), localPath, { isRemoteSynced: false })
  f.state.tasks = [a, b, local]
  f.api.removeTask(b.id)
  await f.until(() => !f.state.tasks.some(t => t.id === b.id))
  await f.api.clearPendingTasks()
  assert.equal(f.state.tasks.length, 0)
  await f.preserved(aPath)
  await f.preserved(bPath)
  assert.deepEqual(f.deleted, [localPath])
  await assert.rejects(fs.stat(localPath), { code: 'ENOENT' })
})

test('D01 same-ID explicit re-download allocates fresh path, retains old same-name file', async t => {
  const f = await fixture(t)
  const original = await f.plant(f.musicDir, 'song.mp3')
  const music = createMusic('same')
  f.state.tasks = [task(music, original)]
  await f.api.addTask(music, '128k', false, 'local', 'overwrite')
  await f.until(() => f.state.tasks[0]?.status === 'completed')
  const newTask = f.state.tasks[0]
  assert.equal(newTask.id, toMD5('same-128k-local'))
  assert.ok(!newTask.isRemoteSynced)
  assert.equal(newTask.filePath, path.join(f.musicDir, 'song_1.mp3'))
  assert.deepEqual(await fs.readFile(newTask.filePath), downloadBytes)
  await f.preserved(original)
  assert.ok(!f.deleted.includes(original))
})

test('D01 explicit retry does not reuse or unlink the old different extension', async t => {
  const f = await fixture(t)
  const original = await f.plant(f.musicDir, 'song.flac')
  const music = createMusic('same')
  const imported = task(music, original)
  f.state.tasks = [imported]
  f.api.retryTask(imported.id)
  await f.until(() => f.state.tasks[0]?.status === 'completed')
  assert.equal(f.state.tasks[0].filePath, path.join(f.musicDir, 'song.mp3'))
  assert.equal(f.confirmations.length, 0)
  await f.preserved(original)
  assert.ok(!f.deleted.includes(original))
})

test('D01 URL-reported format changes do not rename over an unrelated existing file', async t => {
  const f = await fixture(t, { url: 'https://example.invalid/song.m4a', body: m4aHeader })
  const original = await f.plant(f.musicDir, 'song.m4a')
  const temp = await f.plant(f.musicDir, 'song.download.m4a')
  const music = createMusic('same')
  f.state.tasks = [task(music, original)]
  await f.api.addTask(music, '128k', false, 'local', 'overwrite')
  await f.until(() => f.state.tasks[0]?.status === 'completed')
  assert.equal(f.state.tasks[0].filePath, path.join(f.musicDir, 'song_1.m4a'))
  assert.deepEqual(await fs.readFile(f.state.tasks[0].filePath), m4aHeader)
  await f.preserved(original)
  await f.preserved(temp)
})

test('D01 header-reported format changes do not overwrite existing files or leave the task pointing at old path', async t => {
  const f = await fixture(t, { body: m4aHeader })
  const original = await f.plant(f.musicDir, 'song.m4a')
  const music = createMusic('same')
  f.state.tasks = [task(music, original)]
  await f.api.addTask(music, '128k', false, 'local', 'overwrite')
  await f.until(() => f.state.tasks[0]?.status === 'completed')
  const current = f.state.tasks[0]
  assert.equal(current.filePath, path.join(f.musicDir, 'song_1.m4a'))
  assert.equal(current.localFilePath, current.filePath)
  assert.deepEqual(await fs.readFile(current.filePath), m4aHeader)
  await f.preserved(original)
  assert.ok(!f.deleted.includes(original))
})

test('D01 retry upload of imported task downloads anew, never uploads or deletes imported cache path', async t => {
  const f = await fixture(t)
  const music = createMusic('remote')
  const id = toMD5('remote-128k-webdav')
  const original = await f.plant(f.cacheDir, `lx_upload_${id}.mp3`)
  f.state.tasks = [task(music, original, { target: 'webdav', status: 'error' })]
  f.api.retryUploadTask(id)
  await f.until(() => f.deleted.length > 0)
  await f.until(() => f.state.tasks[0]?.status === 'completed')
  assert.deepEqual(f.requested, ['remote'])
  assert.equal(f.uploads.length, 1)
  assert.equal(f.uploads[0].localPath, path.join(f.cacheDir, `lx_upload_${id}_1.mp3`))
  assert.deepEqual(f.uploads[0].bytes, downloadBytes)
  await f.preserved(original)
})

test('D01 imported local-song retry requires a current-library selection, not a foreign source path', async t => {
  const f = await fixture(t)
  const p = await f.plant(f.musicDir, 'library.mp3')
  const music = { ...createMusic('local', 'library', 'local'), meta: { filePath: p, albumName: 'album' } }
  const imported = task(music, p)
  f.state.tasks = [imported]
  f.api.retryTask(imported.id)
  assert.equal(f.state.tasks[0], imported)
  assert.ok(f.toasts.some(msg => msg.includes('本地曲库')))
  assert.deepEqual(f.requested, [])
  assert.deepEqual(f.deleted, [])
  await f.preserved(p)
})


test('D01 remote cleanup does not delete a pre-existing unrelated lyric sidecar', async t => {
  const f = await fixture(t)
  const music = createMusic('remote')
  const id = toMD5('remote-128k-webdav')
  const oldPath = path.join(f.cacheDir, `lx_upload_${id}.mp3`)
  const oldLyric = await f.plant(f.cacheDir, `lx_upload_${id}.lrc`)
  f.state.tasks = [task(music, oldPath, { target: 'webdav', status: 'error' })]
  f.api.retryUploadTask(id)
  const newLyric = path.join(f.cacheDir, `lx_upload_${id}_1.lrc`)
  await f.until(() => f.state.tasks[0]?.status === 'completed' && f.deleted.some(p => p.endsWith('.lrc')))
  assert.equal(f.uploads[0]?.localPath, path.join(f.cacheDir, `lx_upload_${id}_1.mp3`))
  assert.ok(f.deleted.includes(newLyric))
  assert.ok(!f.deleted.includes(oldLyric))
  await f.preserved(oldLyric)
})

test('D01 local re-download with format change writes its own lyric, not pre-existing sidecar', async t => {
  const f = await fixture(t, { url: 'https://example.invalid/song.m4a', body: m4aHeader, writeLyric: true })
  const oldLyric = await f.plant(f.musicDir, 'song.lrc')
  const oldPath = path.join(f.musicDir, 'song.m4a')
  const music = createMusic('same')
  f.state.tasks = [task(music, oldPath)]
  await f.api.addTask(music, '128k', false, 'local', 'overwrite')
  await f.until(() => f.state.tasks[0]?.status === 'completed')
  assert.equal(f.state.tasks[0].filePath, path.join(f.musicDir, 'song_1.m4a'))
  assert.equal(f.state.tasks[0].metadataStatus.lyric, 'success')
  assert.equal(await fs.readFile(path.join(f.musicDir, 'song_1.lrc'), 'utf8'), freshLyric)
  await f.preserved(oldLyric)
})

test('D01 cover metadata uses a unique task cache file, never touches unrelated temp.jpg or cache cover', async t => {
  const f = await fixture(t, { writePicture: true })
  const music = createMusic('same')
  const id = toMD5('same-128k-local')
  const oldTemp = await f.plant(f.musicDir, 'temp.jpg')
  const oldCache = await f.plant(f.cacheDir, `lx_temp_pic_${id}.jpg`)
  f.state.tasks = [task(music, path.join(f.musicDir, 'song.mp3'))]
  await f.api.addTask(music, '128k', false, 'local', 'overwrite')
  await f.until(() => f.state.tasks[0]?.status === 'completed')
  assert.equal(f.state.tasks[0].metadataStatus.cover, 'success')
  const uniqueCover = path.join(f.cacheDir, `lx_temp_pic_${id}_1.jpg`)
  assert.deepEqual(f.coverWrites, [{ path: uniqueCover, bytes: coverBytes }])
  assert.ok(f.deleted.includes(uniqueCover))
  await assert.rejects(fs.stat(uniqueCover), { code: 'ENOENT' })
  await f.preserved(oldTemp)
  await f.preserved(oldCache)
})

for (const extension of ['mp3', 'flac']) {
  test(`D01 retry imported downgraded record cannot overwrite existing local ${extension} without consent`, async t => {
    const f = await fixture(t, { confirm: false })
    const music = createMusic('downgraded')
    const ownedFile = await f.plant(f.musicDir, `song.${extension}`)
    const imported = task(music, '', { id: toMD5('downgraded-320k-local') })
    const local = task(music, ownedFile, { isRemoteSynced: false, status: 'completed' })
    f.state.tasks = [imported, local]
    f.api.retryTask(imported.id)
    // Wait for the asynchronous duplicate handling, not just the dialog to appear.
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(f.confirmations.length, 1)
    assert.equal(f.confirmations[0].title, '重复下载')
    assert.deepEqual(f.state.tasks, [imported, local])
    assert.deepEqual(f.requested, [])
    assert.deepEqual(f.deleted, [])
    assert.deepEqual(f.written, [])
    await f.preserved(ownedFile)
  })
}

test('D01 confirmed collision follows ordinary duplicate behavior and replaces only the selected imported record', async t => {
  const f = await fixture(t)
  const music = createMusic('downgraded')
  const ownedFile = await f.plant(f.musicDir, 'song.mp3')
  const imported = task(music, '', { id: toMD5('downgraded-320k-local') })
  const local = task(music, ownedFile, { isRemoteSynced: false, status: 'completed' })
  f.state.tasks = [imported, local]
  f.api.retryTask(imported.id)
  await f.until(() => f.state.tasks[0]?.status === 'completed')
  assert.equal(f.confirmations.length, 1)
  assert.equal(f.state.tasks.length, 1)
  assert.equal(f.state.tasks[0].id, local.id)
  assert.equal(f.state.tasks[0].filePath, ownedFile)
  assert.deepEqual(await fs.readFile(ownedFile), downloadBytes)
})

test('D01 retry imported downgraded record with no ID collision replaces that record without a prompt', async t => {
  const f = await fixture(t)
  const music = createMusic('downgraded')
  const imported = task(music, '', { id: toMD5('downgraded-320k-local') })
  f.state.tasks = [imported]
  f.api.retryTask(imported.id)
  await f.until(() => f.state.tasks[0]?.status === 'completed')
  assert.equal(f.confirmations.length, 0)
  assert.equal(f.state.tasks.length, 1)
  assert.equal(f.state.tasks[0].id, toMD5('downgraded-128k-local'))
  assert.ok(!f.state.tasks[0].isRemoteSynced)
})
