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
  const replies = []
  const factoryCalls = []
  const legacyCalls = []
  const ordinaryReplies = []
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
            factoryCalls.push({ url, username: options.username })
            return {
              async customRequest(file, { method, headers, data, signal }) {
                assert.equal(signal.aborted, false)
                calls.push({ file, method, headers, data })
                assert.ok(replies.length, `Unexpected ${method} ${file}`)
                const next = replies.shift()
                if (next instanceof Error) throw next
                return next
              },
              async exists(dir) {
                legacyCalls.push(['exists', dir])
                return true
              },
              async putFileContents(...args) {
                assert.equal(args[2].signal.aborted, false)
                legacyCalls.push(['put', ...args])
                const reply = ordinaryReplies.shift()
                if (reply instanceof Error) throw reply
                return reply
              },
              async getFileContents(_path, options) {
                assert.equal(options.signal.aborted, false)
                const reply = ordinaryReplies.shift()
                if (reply instanceof Error) throw reply
                if (reply === undefined) throw httpError(409)
                return reply
              },
            }
          },
        }
      case '@/store/setting/state': return { default: { setting } }
      case '@/core/webdavMusic/logger': return { webDAVLog: { warn() {}, error() {} } }
      default: return {}
    }
  }, exports)
  return { transport: exports, calls, replies, factoryCalls, legacyCalls, ordinaryReplies, setting }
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
    let first = true
    const pending = transport.writeSharedFile(path, 'mine', before, () => {
      if (first) { first = false; return true }
      return changed !== 'local'
    })
    if (changed === 'none') assert.equal((await pending).kind, 'written')
    else await assert.rejects(pending, /lost reply/)
    assert.equal(calls.filter(x => x.method === 'PUT').length, changed === 'none' ? 2 : 1)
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
test('ordinary backup keeps the original unconditional upload and legacy missing behavior', async () => {
  const { transport, calls, legacyCalls } = fixture()
  assert.equal(await transport.downloadFile(path), null)
  await transport.uploadFile(path, 'ordinary')
  assert.deepEqual(legacyCalls.map(([method, file, data, opts]) => opts ? [method,file,data,{overwrite:opts.overwrite}] : [method,file]), [['exists', '/LX_Music'], ['put', path, 'ordinary', { overwrite: true }]])
  assert.deepEqual(calls, [])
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

test('ordinary ambiguous write confirms exact bytes but never replays unknown previous content', async () => {
  for (const body of ['mine', 'other']) {
    const { transport, ordinaryReplies, legacyCalls } = fixture()
    ordinaryReplies.push(httpError(503), body)
    const result = transport.uploadFile(path, 'mine')
    if (body === 'mine') await result
    else await assert.rejects(result, { status: 503 })
    assert.equal(legacyCalls.filter(x => x[0] === 'put').length, 1)
  }
})

test('ordinary GET and locked PUT share the same one-retry bound with local fence', async () => {
  const { transport, ordinaryReplies, legacyCalls } = fixture()
  ordinaryReplies.push(httpError(503), 'new')
  assert.equal(await transport.downloadFile(path), 'new')
  ordinaryReplies.push(httpError(423), httpError(423))
  await assert.rejects(transport.uploadFile(path, 'mine'), { status: 423 })
  assert.equal(legacyCalls.filter(x => x[0] === 'put').length, 2)
})

test('temporary lock then ambiguous ordinary PUT confirms result without a third write', async () => {
  const { transport, ordinaryReplies, legacyCalls } = fixture()
  ordinaryReplies.push(httpError(423), httpError(503), 'mine')
  await transport.uploadFile(path, 'mine')
  assert.equal(legacyCalls.filter(x => x[0] === 'put').length,2)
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
