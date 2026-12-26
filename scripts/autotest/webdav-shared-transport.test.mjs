import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInThisContext } from 'node:vm'
import ts from 'typescript'

const source = new URL('../../src/utils/webdav.ts', import.meta.url)
const { outputText, diagnostics } = ts.transpileModule(readFileSync(source, 'utf8'), {
  fileName: source.pathname,
  reportDiagnostics: true,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
})
assert.deepEqual(diagnostics, [])
const load = runInThisContext(`((require, exports) => {${outputText}\n})`)

const path = '/LX_Music/playlists.json'
const time = 'Wed, 23 Dec 2026 10:00:00 GMT'
const httpError = status => Object.assign(new Error(`HTTP ${status}`), { status })
const response = (status, data, headers = {}) => ({
  status,
  headers: new Headers(headers),
  arrayBuffer: async () => Uint8Array.from(data).buffer,
  text: async () => {
    assert.equal(status, 200, 'only an actual GET body is parsed')
    return data
  },
})

const fixture = () => {
  const calls = []
  const logs = []
  const replies = []
  const factoryCalls = []
  const legacyCalls = []
  const connectionCalls = []
  const connectionReplies = []
  const probeCalls = []
  const probeReplies = []
  const probeFiles = new Map()
  const directories = new Set()
  const directoryCalls = []
  const settleProbe = async (method, file, signal, result, data) => {
    probeCalls.push({ method, file, signal, data })
    assert.equal(signal.aborted, false)
    const reply = probeReplies.shift()
    if (reply instanceof Error) throw reply
    return typeof reply === 'function' ? reply({ method, file, signal, data, result }) : reply ?? result()
  }
  const setting = {
    'sync.webdav.url': 'https://webdav.example.invalid',
    'sync.webdav.username': 'fixture',
    'sync.webdav.password': 'test-fixture',
  }
  const exports = {}
  load(name => {
    switch (name) {
      case 'buffer': return { Buffer }
      case 'webdav':
        return {
          createClient(url, options) {
            factoryCalls.push({ url, username: options.username, password: options.password })
            return {
              async customRequest(file, { method, headers, data, signal }) {
                if (url === 'https://edited.invalid') {
                  return settleProbe(method, file, signal, () => {
                    if (method === 'PUT') {
                      assert.equal(headers['If-None-Match'], '*')
                      if (probeFiles.has(file)) throw httpError(412)
                      probeFiles.set(file, data)
                      return response(201)
                    }
                    assert.equal(method, 'GET')
                    if (!probeFiles.has(file)) throw httpError(404)
                    return response(200, probeFiles.get(file))
                  }, data)
                }
                assert.equal(signal.aborted, false)
                calls.push({ file, method, headers, data })
                assert.ok(replies.length, `Unexpected ${method} ${file}`)
                const next = replies.shift()
                if (next instanceof Error) throw next
                return next
              },
              async exists(dir, { signal } = {}) {
                if (url === 'https://edited.invalid') {
                  assert.equal(signal.aborted, false)
                  directoryCalls.push(['exists', dir])
                  return directories.has(dir)
                }
                legacyCalls.push(['exists', dir])
                return true
              },
              async createDirectory(dir, { signal }) {
                assert.equal(url, 'https://edited.invalid')
                assert.equal(signal.aborted, false)
                directoryCalls.push(['mkdir', dir])
                directories.add(dir)
              },
              async deleteFile(file, { signal }) {
                assert.equal(url, 'https://edited.invalid')
                return settleProbe('DELETE', file, signal, () => {
                  if (!probeFiles.delete(file)) throw httpError(404)
                })
              },
              async getDirectoryContents(file, { signal }) {
                connectionCalls.push({ file, url, username: options.username, password: options.password, signal })
                assert.equal(signal.aborted, false)
                assert.ok(connectionReplies.length, 'unexpected connection test')
                const reply = connectionReplies.shift()
                if (reply instanceof Error) throw reply
                return typeof reply === 'function' ? reply(signal) : reply
              },
            }
          },
        }
      case '@/store/setting/state': return { default: { setting } }
      case '@/core/webdavMusic/logger': return { webDAVLog: { warn() {}, error() {} }, webDAVSyncLog: { warn: text => logs.push(text) } }
      default: return {}
    }
  }, exports)
  return { transport: exports, logs, calls, replies, factoryCalls, legacyCalls, connectionCalls, connectionReplies, setting, probeCalls, probeReplies, probeFiles, directories, directoryCalls }
}

for (const etag of ['"quoted"', 'providerUnquoted']) {
  test(`W01 accepts the server ETag verbatim: ${etag}`, async () => {
    const { transport, calls, replies } = fixture()
    replies.push(response(200, 'existing', { ETag: etag, 'Last-Modified': time }), response(304))
    const first = await transport.readSharedFile(path)
    assert.equal(first.etag, etag)
    const matched = await transport.readSharedFile(path, { cached: first })
    assert.equal(matched.body, 'existing')
    assert.equal(calls[1].headers['If-None-Match'], etag)
    assert.equal(calls[1].headers['If-Modified-Since'], undefined)

    replies.push(response(204, undefined, { etag: '"updated"' }))
    const result = await transport.writeSharedFile(path, 'updated', matched)
    assert.equal(calls[2].headers['If-Match'], etag)
    assert.equal(calls[2].headers['If-Unmodified-Since'], undefined)
    assert.equal(result.current.etag, '"updated"')
  })
}

for (const etag of [undefined, 'W/"weak"']) {
  test(`W02 uses Last-Modified for updates when ETag is ${etag ?? 'absent'}`, async () => {
    const { transport, calls, replies } = fixture()
    const headers = { 'Last-Modified': time }
    if (etag) headers.ETag = etag
    replies.push(response(200, 'old', headers), response(304), response(204))
    const first = await transport.readSharedFile(path)
    const same = await transport.readSharedFile(path, { cached: first })
    assert.equal(calls[1].headers['If-None-Match'], etag)
    assert.equal(calls[1].headers['If-Modified-Since'], etag ? undefined : time)
    await transport.writeSharedFile(path, 'new', same)
    assert.equal(calls[2].headers['If-Match'], undefined)
    assert.equal(calls[2].headers['If-Unmodified-Since'], time)
  })
}

test('W03 refuses to write without a strong validator or Last-Modified', async () => {
  for (const headers of [{}, { ETag: 'W/"weak"' }, { ETag: '*' }]) {
    const { transport, calls, replies } = fixture()
    replies.push(response(200, 'old', headers))
    const current = await transport.readSharedFile(path)
    assert.deepEqual(await transport.writeSharedFile(path, 'new', current), { kind: 'missing_validator' })
    assert.deepEqual(calls.map(call => call.method), ['GET'])
  }
})

test('W04 creates conditionally and rereads without stale validators after 412', async () => {
  const { transport, calls, replies, legacyCalls } = fixture()
  replies.push(httpError(404), httpError(412), response(200, 'other client', { ETag: 'winner' }))
  const missing = await transport.readSharedFile(path)
  assert.deepEqual(missing, { kind: 'missing' })
  assert.deepEqual(await transport.writeSharedFile(path, 'my first upload', missing), { kind: 'precondition_failed' })
  assert.deepEqual(legacyCalls, [['exists', '/LX_Music']])
  assert.equal(calls[1].headers['If-None-Match'], '*')
  assert.equal(calls[1].headers['If-Match'], undefined)
  await assert.rejects(transport.writeSharedFile(path, 'my first upload', missing), /shared_target_changed/)
  const round = await transport.readSharedFile(path, { refresh: true })
  assert.equal(round.body, 'other client')
  assert.equal(calls[2].headers['If-None-Match'], undefined)
  assert.deepEqual(calls.map(call => call.method), ['GET', 'PUT', 'GET'])
})

test('W04 stale update cannot resubmit the same version or send the old ETag while refreshing', async () => {
  const { transport, calls, replies } = fixture()
  replies.push(response(200, 'old', { etag: 'old' }), httpError(412), response(200, 'remote update', { etag: 'new' }))
  const previous = await transport.readSharedFile(path)
  assert.deepEqual(await transport.writeSharedFile(path, 'mine', previous), { kind: 'precondition_failed' })
  assert.equal(calls[1].headers['If-Match'], 'old')
  await assert.rejects(transport.writeSharedFile(path, 'mine', previous), /shared_target_changed/)
  const fresh = await transport.readSharedFile(path, { cached: previous, refresh: true })
  assert.equal(fresh.etag, 'new')
  assert.deepEqual(calls.map(call => call.method), ['GET', 'PUT', 'GET'])
  assert.equal(calls[2].headers['If-None-Match'], undefined)
})

test('W05 successful PUT without validators neither rereads nor carries old validators forward', async () => {
  const { transport, calls, replies } = fixture()
  replies.push(response(200, 'old', { etag: 'old', 'Last-Modified': time }), response(204))
  const previous = await transport.readSharedFile(path)
  const result = await transport.writeSharedFile(path, 'mine', previous)
  assert.equal(result.kind, 'written')
  assert.equal(result.current.body, 'mine')
  assert.equal(result.current.etag, undefined)
  assert.equal(result.current.lastModified, undefined)
  assert.equal(calls.length, 2)

  replies.push(response(200, 'mine', { etag: 'new' }))
  const now = await transport.readSharedFile(path, { cached: result.current })
  assert.equal(now.etag, 'new')
  assert.equal(calls[2].headers['If-None-Match'], undefined)
  assert.equal(calls[2].headers['If-Modified-Since'], undefined)
})

test('shared reads distinguish 409 from 404 and refuse partial or unsolicited unchanged responses', async () => {
  const { transport, replies } = fixture()
  replies.push(httpError(409), response(206), response(304))
  for (const status of [409, 206, 304]) await assert.rejects(transport.readSharedFile(path), { status })
})

test('versions and cache validators belong to the exact file and WebDAV account', async () => {
  const { transport, calls, replies, setting, factoryCalls } = fixture()
  const otherPath = '/elsewhere/playlists.json'
  replies.push(response(200, 'old', { etag: 'old' }), response(200, 'other directory'), response(200, 'other account'))
  const first = await transport.readSharedFile(path)
  await assert.rejects(transport.writeSharedFile(otherPath, 'overwrite', first), /shared_target_changed/)
  await transport.readSharedFile(otherPath, { cached: first })
  assert.equal(calls[1].headers['If-None-Match'], undefined)
  setting['sync.webdav.username'] = 'other'
  await assert.rejects(transport.writeSharedFile(path, 'overwrite', first), /shared_target_changed/)
  await transport.readSharedFile(path, { cached: first })
  assert.equal(calls[2].headers['If-None-Match'], undefined)
  assert.deepEqual(factoryCalls.map(call => call.username), ['fixture', 'other'])
})

test('W02 lost PUT reply reads cloud before retry, successful content is not resubmitted', async () => {
  const { transport, calls, replies } = fixture()
  replies.push(response(200, 'old', { etag: 'old' }), new Error('connection ended'),
    response(200, 'mine', { etag: 'new' }))
  const before = await transport.readSharedFile(path)
  assert.equal((await transport.writeSharedFile(path, 'mine', before)).kind, 'written')
  await assert.rejects(transport.writeSharedFile(path, 'mine', before), /shared_target_changed/)
  assert.deepEqual(calls.map(call => call.method), ['GET', 'PUT', 'GET'])
})

test('W02 failed PUT reads original unchanged version; retry once, never replay stale local or cloud content', async () => {
  for (const changed of ['none', 'local', 'cloud']) {
    const { transport, calls, replies } = fixture()
    replies.push(response(200, 'old', { etag: 'old' }), new Error('lost reply'),
      response(200, changed === 'cloud' ? 'other' : 'old', { etag: changed === 'cloud' ? 'new' : 'old' }))
    if (changed === 'none') replies.push(response(204))
    const before = await transport.readSharedFile(path)
    let checks = 0
    const pending = transport.writeSharedFile(path, 'mine', before, () => ++checks === 1 || changed !== 'local')
    if (changed === 'none') assert.equal((await pending).kind, 'written')
    else await assert.rejects(pending, /lost reply/)
    assert.equal(calls.filter(x => x.method === 'PUT').length, changed === 'none' ? 2 : 1)
    assert.equal(checks, changed === 'cloud' ? 1 : 2)
  }
})

test('W01 temporary GET failure retries once, non-temporary failure does not', async () => {
  const { transport, calls, replies } = fixture()
  replies.push(new Error('network down'), response(200, 'recovered'))
  assert.equal((await transport.readSharedFile(path)).body, 'recovered')
  replies.push(httpError(401))
  await assert.rejects(transport.readSharedFile(path, { refresh: true }), { status: 401 })
  assert.equal(calls.length, 3)
})
test('explicit manual backup supports unconditional overwrite of existing content, and creation stays conditional', async () => {
  const { transport, calls, replies } = fixture()
  replies.push(response(200, 'old'), response(204), httpError(404), response(204))
  const before = await transport.readSharedFile(path)
  assert.equal((await transport.writeSharedFile(path, 'ordinary', before, () => true, true)).kind, 'written')
  assert.equal(calls[1].headers['If-Match'], undefined)
  assert.equal(calls[1].headers['If-None-Match'], undefined)
  const missing = await transport.readSharedFile(path)
  assert.deepEqual(missing, { kind: 'missing' })
  assert.equal((await transport.writeSharedFile(path, 'new', missing, () => true, true)).kind, 'written')
  assert.equal(calls[3].headers['If-None-Match'], '*')
})

test('late first PUT and an uncertain second PUT retain recovery for next round without extra GET', async () => {
  for (const result of [httpError(412), httpError(503)]) {
    const { transport, calls, replies } = fixture()
    replies.push(response(200, 'old', { etag: 'old' }), new Error('lost reply'),
      response(200, 'old', { etag: 'old' }), result)
    const before = await transport.readSharedFile(path)
    await assert.rejects(transport.writeSharedFile(path, 'mine', before))
    assert.deepEqual(calls.map(x => x.method), ['GET', 'PUT', 'GET', 'PUT'])
  }
})

test('ambiguous first PUT and failed confirmation read makes exactly one GET attempt', async () => {
  const { transport, calls, replies } = fixture()
  replies.push(response(200, 'old', { etag: 'old' }), httpError(503), httpError(503))
  const before = await transport.readSharedFile(path)
  await assert.rejects(transport.writeSharedFile(path, 'mine', before))
  assert.deepEqual(calls.map(x => x.method), ['GET', 'PUT', 'GET'])
})

test('manual ambiguous write confirms exact bytes but never replays changed remote content', async () => {
  for (const body of ['mine', 'other']) {
    const { transport, calls, replies } = fixture()
    replies.push(response(200, 'old'), httpError(503), response(200, body))
    const current = await transport.readSharedFile(path)
    const result = transport.writeSharedFile(path, 'mine', current, () => true, true)
    if (body === 'mine') assert.equal((await result).kind, 'written')
    else await assert.rejects(result, { status: 503 })
    assert.deepEqual(calls.map(x => x.method), ['GET', 'PUT', 'GET'])
  }
})

test('manual GET and locked PUT share the one-retry bound with local fence', async () => {
  for (const localChanged of [false, true]) {
    const { transport, calls, replies } = fixture()
    replies.push(httpError(503), response(200, 'old'), httpError(423), response(200, 'old'), httpError(423))
    const current = await transport.readSharedFile(path)
    let checks = 0
    await assert.rejects(transport.writeSharedFile(path, 'mine', current, () => ++checks === 1 || !localChanged, true), { status: 423 })
    assert.deepEqual(calls.map(x => x.method), localChanged ? ['GET', 'GET', 'PUT', 'GET'] : ['GET', 'GET', 'PUT', 'GET', 'PUT'])
  }
})

test('temporary lock then ambiguous manual PUT keeps recovery without a third write', async () => {
  const { transport, calls, replies } = fixture()
  replies.push(response(200, 'old'), httpError(423), response(200, 'old'), httpError(503))
  const current = await transport.readSharedFile(path)
  await assert.rejects(transport.writeSharedFile(path, 'mine', current, () => true, true), { status: 503 })
  assert.deepEqual(calls.map(x => x.method), ['GET', 'PUT', 'GET', 'PUT'])
  // The next round observes whether the uncertain write completed.
  replies.push(response(200, 'mine'))
  assert.equal((await transport.readSharedFile(path)).body, 'mine')
})

test('ZIP uses identical version checks and byte-preserving readback after lost PUT', async()=>{
  const {transport,calls,replies}=fixture()
  const file='/LX_Music/themes.zip'
  const old=Uint8Array.from([80,75,0,255])
  const next=Uint8Array.from([80,75,1,254,0])
  replies.push(response(200,old,{etag:'old'}),new Error('lost response'),response(200,next,{etag:'new'}))
  const current=await transport.readSharedFile(file)
  assert.equal(current.body,Buffer.from(old).toString('base64'))
  const result=await transport.writeSharedFile(file,Buffer.from(next).toString('base64'),current)
  assert.equal(result.kind,'written')
  assert.equal(calls[1].headers['If-Match'],'old')
  assert.equal(calls[1].headers['Content-Type'],'application/zip')
  assert.deepEqual([...calls[1].data],[...next])
  assert.deepEqual(calls.map(x=>x.method),['GET','PUT','GET'])
})
test('only explicit manual overwrite permits absent validator and still honors a usable ETag',async()=>{
  for (const headers of [{},{etag:'available'}]) {
    const {transport,calls,replies}=fixture()
    replies.push(response(200,'old',headers),httpError(412))
    const current=await transport.readSharedFile(path)
    const result=await transport.writeSharedFile(path,'new',current,()=>true,true)
    assert.equal(result.kind,'precondition_failed')
    assert.equal(calls[1].headers['If-Match'],headers.etag)
    assert.deepEqual(calls.map(x=>x.method),['GET','PUT'])
  }
})

const editedConfig = { url: 'https://edited.invalid', username: 'edited', password: 'edited-fixture', path: ' /configured//sync/ ' }
test('configuration test uses a temporary client and leaves the existing cached client/credentials unchanged', async () => {
  const { transport, calls, replies, factoryCalls, connectionCalls, connectionReplies, setting, probeCalls, probeFiles } = fixture()
  replies.push(response(200, 'old', { etag: 'old' }), response(204))
  const previous = await transport.readSharedFile(path)
  connectionReplies.push([])
  assert.equal(await transport.testConnection(editedConfig), true)
  assert.equal(connectionCalls.length, 1)
  const { signal, ...connection } = connectionCalls[0]
  const { path: _, ...credentials } = editedConfig
  assert.deepEqual(connection, { ...credentials, file: '/configured/sync' })
  assert.deepEqual(probeCalls.map(x => x.method), ['PUT', 'GET', 'DELETE'])
  assert.match(probeCalls[0].file, /^\/configured\/sync\/\.lx-webdav-test-[a-z0-9-]+\.txt$/)
  assert.ok(probeCalls.every(x => x.file === probeCalls[0].file))
  assert.equal(probeFiles.size, 0)
  assert.equal(setting['sync.webdav.url'], 'https://webdav.example.invalid')
  assert.equal(setting['sync.webdav.username'], 'fixture')
  assert.equal(setting['sync.webdav.password'], 'test-fixture')
  assert.equal((await transport.writeSharedFile(path, 'old-server-write', previous)).kind, 'written')
  assert.deepEqual(factoryCalls.map(x => x.url), ['https://webdav.example.invalid', 'https://edited.invalid'])
  assert.deepEqual(calls.map(x=>x.method), ['GET','PUT'])
})

test('configuration connection test retries temporary network failure once, not invalid credentials', async () => {
  const { transport, connectionCalls, connectionReplies } = fixture()
  connectionReplies.push(httpError(503), [])
  assert.equal(await transport.testConnection(editedConfig), true)
  assert.equal(connectionCalls.length, 2)
  connectionReplies.push(httpError(401))
  await assert.rejects(transport.testConnection(editedConfig), { status: 401 })
  assert.equal(connectionCalls.length, 3)
  connectionReplies.push(httpError(503), httpError(503))
  await assert.rejects(transport.testConnection(editedConfig), { status: 503 })
  assert.equal(connectionCalls.length, 5)
})

test('cancelling a temporary connection test aborts in-flight work and prevents retry, including delayed success', async () => {
  for (const delayedSuccess of [false, true]) {
    const { transport, connectionCalls, connectionReplies } = fixture()
    let controller = new AbortController()
    let pendingReply
    connectionReplies.push(signal => new Promise((resolve, reject) => {
      pendingReply = resolve
      if (!delayedSuccess) signal.addEventListener('abort', () => reject(new Error('aborted')))
    }))
    const active = transport.testConnection(editedConfig, controller.signal)
    controller.abort()
    assert.equal(connectionCalls[0].signal.aborted, true)
    if (delayedSuccess) pendingReply([])
    await assert.rejects(active, /aborted|取消/)
    assert.equal(connectionCalls.length, 1)
    await assert.rejects(transport.testConnection(editedConfig, controller.signal), /取消/)
    assert.equal(connectionCalls.length, 1)
  }
})

test('configuration tests the requested directory, never a permitted root instead of a forbidden target', async () => {
  const { transport, connectionCalls, connectionReplies, probeCalls } = fixture()
  connectionReplies.push(httpError(403))
  await assert.rejects(transport.testConnection(editedConfig), { status: 403 })
  assert.deepEqual(connectionCalls.map(x => x.file), ['/configured/sync'])
  assert.equal(probeCalls.length, 0)
})

test('configuration creates a missing directory using the shared helper and then tests read/write/delete there', async () => {
  const { transport, directoryCalls, connectionCalls, connectionReplies, probeCalls, probeFiles, directories } = fixture()
  directories.add('/configured')
  connectionReplies.push(httpError(404), [])
  assert.equal(await transport.testConnection(editedConfig), true)
  assert.deepEqual(directoryCalls, [['exists', '/configured'], ['exists', '/configured/sync'], ['mkdir', '/configured/sync']])
  assert.deepEqual(connectionCalls.map(x => x.file), ['/configured/sync', '/configured/sync'])
  assert.deepEqual(probeCalls.map(x => x.method), ['PUT', 'GET', 'DELETE'])
  assert.equal(probeFiles.size, 0)
})

test('configuration rejects a read-only target or a name collision without deleting files', async () => {
  for (const status of [403, 412]) {
    const { transport, connectionReplies, probeCalls, probeReplies } = fixture()
    connectionReplies.push([])
    probeReplies.push(httpError(status))
    await assert.rejects(transport.testConnection(editedConfig), { status })
    assert.deepEqual(probeCalls.map(x => x.method), ['PUT'])
  }
})

test('configuration rejects corrupt readback and cleans the owned temporary file', async () => {
  const { transport, connectionReplies, probeReplies, probeCalls, probeFiles } = fixture()
  connectionReplies.push([])
  probeReplies.push(undefined, response(200, 'not the probe'))
  await assert.rejects(transport.testConnection(editedConfig), /内容不一致/)
  assert.deepEqual(probeCalls.map(x => x.method), ['PUT', 'GET', 'DELETE'])
  assert.equal(probeFiles.size, 0)
})

test('configuration rejects a target with failed delete permission', async () => {
  const { transport, connectionReplies, probeReplies, probeCalls } = fixture()
  connectionReplies.push([])
  probeReplies.push(undefined, undefined, httpError(403))
  await assert.rejects(transport.testConnection(editedConfig), { status: 403 })
  assert.deepEqual(probeCalls.map(x => x.method), ['PUT', 'GET', 'DELETE'])
})

test('cancel a connection probe after its PUT completed, but before reply: clean only that file, never save or retry', async () => {
  const { transport, connectionReplies, probeReplies, probeCalls, probeFiles } = fixture()
  const controller = new AbortController()
  let finishPut
  connectionReplies.push([])
  probeReplies.push(({ result }) => {
    const response = result()
    return new Promise(resolve => { finishPut = () => resolve(response) })
  })
  const active = transport.testConnection(editedConfig, controller.signal)
  while (!finishPut) await new Promise(resolve => setImmediate(resolve))
  controller.abort()
  finishPut()
  await assert.rejects(active, /取消/)
  assert.deepEqual(probeCalls.map(x => x.method), ['PUT', 'DELETE'])
  assert.equal(probeFiles.size, 0)
})

test('after a cancelled uncertain PUT, remove the probe only when its contents prove ownership', async () => {
  for (const own of [false, true]) {
    const { transport, connectionReplies, probeReplies, probeCalls, probeFiles } = fixture()
    const controller = new AbortController()
    connectionReplies.push([])
    probeReplies.push(({ file, data }) => {
      probeFiles.set(file, own ? data : 'not owned')
      controller.abort()
      throw new Error('aborted')
    })
    await assert.rejects(transport.testConnection(editedConfig, controller.signal), /aborted/)
    assert.deepEqual(probeCalls.map(x => x.method), own ? ['PUT', 'GET', 'DELETE'] : ['PUT', 'GET'])
    assert.equal(probeFiles.size, own ? 0 : 1)
  }
})

test('cancel during cleanup; allow the owned deletion to complete without a test retry or a success', async () => {
  const { transport, connectionReplies, probeReplies, probeCalls, probeFiles } = fixture()
  const controller = new AbortController()
  connectionReplies.push([])
  let finishDelete
  probeReplies.push(undefined, undefined, ({ result }) => new Promise(resolve => {
    finishDelete = () => resolve(result())
  }))
  const active = transport.testConnection(editedConfig, controller.signal)
  while (!finishDelete) await new Promise(resolve => setImmediate(resolve))
  controller.abort()
  finishDelete()
  await assert.rejects(active, /取消/)
  assert.deepEqual(probeCalls.map(x => x.method), ['PUT', 'GET', 'DELETE'])
  assert.equal(probeFiles.size, 0)
})


test('read retry records HTTP status once without logging body or DAV path', async () => {
  const f = fixture()
  f.replies.push(httpError(503), response(200,'do-not-log-body', {etag:'v1'}))
  assert.equal((await f.transport.readSharedFile(path)).kind,'present')
  assert.equal(f.logs.filter(line => line.includes('event=transport_retry status=retry http_status=503')).length,1)
  assert.equal(f.logs.join(' ').includes(path),false)
  assert.equal(f.logs.join(' ').includes('do-not-log-body'),false)
})
