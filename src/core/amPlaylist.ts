export interface AmMediaPlaylist {
  segments: { url: string; range?: string }[]
  prefetchKey: string
  songKey: string
}

export const parseAttributeList = (text: string): Record<string, string> => {
  const attrs: Record<string, string> = {}
  let i = 0
  while (i < text.length) {
    const eq = text.indexOf('=', i)
    if (eq < 0) break
    const key = text.slice(i, eq).trim()
    let j = eq + 1
    let value = ''
    if (text[j] === '"') {
      const end = text.indexOf('"', j + 1)
      if (end < 0) break
      value = text.slice(j + 1, end)
      const next = text.indexOf(',', end)
      i = next < 0 ? text.length : next + 1
    } else {
      const end = text.indexOf(',', j)
      value = text.slice(j, end < 0 ? text.length : end)
      i = end < 0 ? text.length : end + 1
    }
    if (key) attrs[key] = value
  }
  return attrs
}

export const resolveUrl = (base: string, relative: string): string => {
  const rel = String(relative || '').trim()
  if (!rel) return base
  if (/^https?:\/\//i.test(rel)) return rel
  if (rel.startsWith('//')) return `${base.slice(0, base.indexOf('://') + 1)}${rel}`
  const clean = base.split('?')[0].split('#')[0]
  const slash = clean.lastIndexOf('/')
  return slash >= 0 ? `${clean.slice(0, slash + 1)}${rel}` : rel
}

export const parseMediaPlaylist = (text: string, baseUrl: string): AmMediaPlaylist => {
  const segments: AmMediaPlaylist['segments'] = []
  const offsets = new Map<string, number>()
  let nextRange = ''
  let prefetchKey = ''
  let songKey = ''
  const add = (uri: string, range = '') => {
    const url = resolveUrl(baseUrl, uri)
    if (!/^https?:\/\//i.test(url)) throw new Error('AM 播放列表包含无效片段地址')
    if (!range) {
      segments.push({ url })
      return
    }
    const match = /^(\d+)(?:@(\d+))?$/.exec(range)
    if (!match) throw new Error('AM 播放列表片段范围无效')
    const length = Number(match[1])
    const start = match[2] == null ? offsets.get(url) ?? 0 : Number(match[2])
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || length <= 0 ||
        !Number.isSafeInteger(start + length)) throw new Error('AM 播放列表片段范围无效')
    offsets.set(url, start + length)
    segments.push({ url, range: `bytes=${start}-${start + length - 1}` })
  }
  for (const line of text.split('\n').map((value) => value.trim())) {
    if (!line) continue
    if (line.startsWith('#EXT-X-MAP:')) {
      const attrs = parseAttributeList(line.slice('#EXT-X-MAP:'.length))
      if (attrs.URI) add(attrs.URI, attrs.BYTERANGE)
    } else if (line.startsWith('#EXT-X-KEY:')) {
      const uri = parseAttributeList(line.slice('#EXT-X-KEY:'.length)).URI ?? ''
      if (!uri.startsWith('skd://')) continue
      if (!prefetchKey) prefetchKey = uri
      else if (!songKey && uri !== prefetchKey) songKey = uri
    } else if (line.startsWith('#EXT-X-BYTERANGE:')) {
      nextRange = line.slice('#EXT-X-BYTERANGE:'.length)
    } else if (!line.startsWith('#')) {
      add(line, nextRange)
      nextRange = ''
    }
  }
  return { segments, prefetchKey, songKey }
}