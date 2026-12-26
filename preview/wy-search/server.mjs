import http from 'node:http'
import path from 'node:path'
import { createCipheriv, createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 4177
const EAPI_KEY = Buffer.from('e82ckenh8dichen8')
const EAPI_ENDPOINT = 'https://interface.music.163.com/eapi/batch'

const API_DEFINITIONS = {
  cloudsearch: {
    name: '/api/cloudsearch/pc',
    payload: ({ keyword, page, limit }) => ({
      s: keyword,
      type: 1,
      limit,
      total: page === 1,
      offset: limit * (page - 1),
    }),
  },
  songListPage: {
    name: '/api/search/song/list/page',
    payload: ({ keyword, page, limit }) => ({
      keyword,
      needCorrect: '1',
      channel: 'typing',
      offset: limit * (page - 1),
      scene: 'normal',
      total: page === 1,
      limit,
    }),
  },
}

const encryptEapi = (url, payload) => {
  const text = JSON.stringify(payload)
  const digest = createHash('md5')
    .update(`nobody${url}use${text}md5forencrypt`)
    .digest('hex')
  const data = `${url}-36cd479b6b5-${text}-36cd479b6b5-${digest}`
  const cipher = createCipheriv('aes-128-ecb', EAPI_KEY, null)
  const encrypted = Buffer.concat([cipher.update(Buffer.from(data, 'utf8')), cipher.final()])
  return encrypted.toString('hex').toUpperCase()
}

const cleanCookie = (value) =>
  String(value || '')
    .replace(/[\r\n]+/g, '')
    .trim()

const parseSongs = (api, raw) => {
  if (!raw || typeof raw !== 'object') return []
  if (api === 'songListPage') {
    const resources = raw.data?.resources
    if (!Array.isArray(resources)) return []
    return resources.map((item) => item?.baseInfo?.simpleSongData).filter(Boolean)
  }
  const songs = raw.result?.songs
  return Array.isArray(songs) ? songs : []
}

const sendJson = (res, status, payload) => {
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text),
  })
  res.end(text)
}

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 1024 * 1024) {
        reject(new Error('body_too_large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })

const handleSearch = async (req, res) => {
  const startedAt = Date.now()
  let body
  try {
    body = JSON.parse(await readBody(req) || '{}')
  } catch {
    sendJson(res, 400, { ok: false, message: '请求体不是合法 JSON' })
    return
  }

  const definition = API_DEFINITIONS[body.api]
  if (!definition) {
    sendJson(res, 400, { ok: false, message: '未知接口' })
    return
  }

  const keyword = String(body.keyword || '').trim()
  if (!keyword) {
    sendJson(res, 400, { ok: false, message: '请输入搜索关键词' })
    return
  }

  const page = Math.max(1, Math.min(100, Number(body.page) || 1))
  const limit = Math.max(1, Math.min(100, Number(body.limit) || 30))
  const authMode = body.authMode === 'cookie' ? 'cookie' : 'anonymous'
  const cookie = cleanCookie(body.cookie)
  const payload = definition.payload({ keyword, page, limit })
  const params = encryptEapi(definition.name, payload)
  const form = `params=${encodeURIComponent(params)}`

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36',
    origin: 'https://music.163.com',
    Referer: 'https://music.163.com/',
    'Content-Type': 'application/x-www-form-urlencoded',
  }
  if (authMode === 'cookie' && cookie) headers.cookie = cookie

  try {
    const response = await fetch(EAPI_ENDPOINT, {
      method: 'POST',
      headers,
      body: form,
      signal: AbortSignal.timeout(20000),
    })
    const text = await response.text()
    let raw = null
    try {
      raw = text ? JSON.parse(text) : null
    } catch {}
    const elapsedMs = Date.now() - startedAt
    const songs = parseSongs(body.api, raw)
    sendJson(res, 200, {
      ok: true,
      api: body.api,
      endpoint: definition.name,
      authMode,
      usedCookie: Boolean(headers.cookie),
      requestPayload: payload,
      status: response.status,
      statusText: response.statusText,
      code: raw?.code ?? null,
      message: raw?.message || raw?.msg || '',
      elapsedMs,
      songs,
      raw: raw ?? text,
      emptyResponse: text.length === 0,
    })
  } catch (error) {
    sendJson(res, 200, {
      ok: false,
      api: body.api,
      endpoint: definition.name,
      authMode,
      usedCookie: Boolean(headers.cookie),
      message: error?.name === 'TimeoutError' ? '请求超时（20 秒）' : String(error?.message || error),
      elapsedMs: Date.now() - startedAt,
    })
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const html = await readFile(path.join(__dirname, 'index.html'))
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(html)
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/wy-search') {
      await handleSearch(req, res)
      return
    }
    sendJson(res, 404, { ok: false, message: 'not found' })
  } catch (error) {
    sendJson(res, 500, { ok: false, message: String(error?.message || error) })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`WY search test page: http://127.0.0.1:${PORT}`)
})
