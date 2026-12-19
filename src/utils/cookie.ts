/**
 * The single cookie sanitizer for the whole project.
 *
 * Measured on device (2026-11-05): a pasted NetEase cookie was 36657 bytes (normal is 300-600).
 * It was a whole block copied out of a browser: `Cookie:` prefix, newlines, duplicate keys,
 * even full-width semicolons. The failure mode is confusing:
 * - the account endpoint (`/api/nuser/account/get`) still returns a nickname, so the UI says
 *   "cookie valid";
 * - list/detail endpoints are rejected (oversized request header, illegal characters), retried
 *   three times, then surface a bare `try max num`.
 *
 * Every place that reads a cookie from settings and sends it must pass through this function.
 * Rules (drop the segment rather than send dirty data):
 * 1. strip a leading `Cookie:` prefix;
 * 2. treat newline, tab, full-width semicolon and `&` as separators;
 * 3. every segment must be `key=value`, key restricted to letters/digits/underscore/dash/dot
 *    and at most 64 chars;
 * 4. keep only the first value for a duplicated key;
 * 5. drop a single value longer than 8192 bytes (no real token is that long).
 */
const KEY_PATTERN = /^[A-Za-z0-9_\-.]+$/
const MAX_KEY_LEN = 64
const MAX_VALUE_LEN = 8192

const splitCookie = (raw: string): string[] =>
  raw.replace(/^\s*cookie\s*:\s*/i, '').split(/[\r\n\t\u2028\u2029；;&]+/)

export const sanitizeCookie = (raw?: string | null): string => {
  if (!raw) return ''

  const seen = new Set<string>()
  const parts: string[] = []
  for (const segment of splitCookie(String(raw))) {
    const item = segment.trim()
    if (!item) continue
    const eq = item.indexOf('=')
    if (eq <= 0) continue
    const key = item.slice(0, eq).trim()
    const value = item.slice(eq + 1).trim()
    // Illegal key: this segment is pasted prose or a JSON fragment, not a cookie pair.
    if (!key || key.length > MAX_KEY_LEN || !KEY_PATTERN.test(key)) continue
    // Value far too long to be a token.
    if (value.length > MAX_VALUE_LEN) continue
    if (seen.has(key)) continue
    seen.add(key)
    parts.push(`${key}=${value}`)
  }
  return parts.join('; ')
}

type WyCookieFields = { MUSIC_U?: string; __csrf?: string }

export const normalizeWyCookie = (raw: string, updates?: WyCookieFields): string => {
  const fields = splitCookie(raw).map((field) => field.trim())
  const first = new Map<string, number>()
  let changed = false
  for (const [index, field] of fields.entries()) {
    const match = /^(MUSIC_U|__csrf)\s*=\s*(.*)$/.exec(field)
    if (!match) continue
    const [, key, value] = match
    const previous = first.get(key)
    if (previous === undefined) {
      first.set(key, index)
      continue
    }
    // Older builds appended each renewal; a later nonempty value supersedes the first.
    if (value && value.length <= MAX_VALUE_LEN && !/\s/.test(value)) {
      fields[previous] = `${key}=${value}`
    }
    fields[index] = ''
    changed = true
  }

  for (const key of ['MUSIC_U', '__csrf'] as const) {
    const value = updates?.[key]
    if (!value || value.length > MAX_VALUE_LEN || /[\s;；&]/.test(value)) continue
    const index = first.get(key)
    const field = `${key}=${value}`
    if (index === undefined) fields.push(field)
    else fields[index] = field
    changed = true
  }
  return changed ? fields.filter(Boolean).join('; ') : raw
}

/**
 * Warns at most once per source.
 *
 * Before 2026-11-05 every request warned (one song-detail page produced dozens of lines), which
 * buried the real errors. Dedupe by tag, and include the surviving key list only on the first hit.
 */
const cookieWarned = new Set<string>()

export const sanitizeCookieWithLog = (raw?: string | null, tag = 'cookie'): string => {
  const before = raw ? String(raw).length : 0
  const cleaned = sanitizeCookie(raw)
  if (before > 2000 && !cookieWarned.has(tag)) {
    cookieWarned.add(tag)
    const keys = cleaned
      ? cleaned
          .split('; ')
          .map((kv) => kv.slice(0, kv.indexOf('=')))
          .join(',')
      : '(none)'
    console.warn(
      `[COOKIE] ${tag} 原始长度 ${before} 异常（正常 300~600），清洗后 ${cleaned.length} 字节；保留键：${keys}`
    )
  }
  return cleaned
}
