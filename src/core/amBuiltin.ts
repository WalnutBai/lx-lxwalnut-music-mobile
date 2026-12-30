import CryptoJS from 'crypto-js'
import { httpFetch } from '@/utils/request'
import settingState from '@/store/setting/state'
import { log } from '@/utils/log'

/**
 * 内置 AM 接口（白音乐同款）。
 *
 * 说明：这是运行在用户设备上的 JS，任何客户端混淆都只能提高阅读成本，
 * 不能替代服务端鉴权。这里按五层处理：阿拉伯字符 + 零宽噪声 → XOR →
 * Base64 → AES-CBC → 迷你 VM 拼接，避免仓库里出现明文地址。
 */
export const AM_STOREFRONTS = [
  { id: 'us', label: '美国' },
  { id: 'cn', label: '中国大陆' },
  { id: 'hk', label: '中国香港' },
  { id: 'tw', label: '中国台湾' },
  { id: 'jp', label: '日本' },
  { id: 'kr', label: '韩国' },
  { id: 'sg', label: '新加坡' },
  { id: 'gb', label: '英国' },
  { id: 'de', label: '德国' },
  { id: 'fr', label: '法国' },
  { id: 'ca', label: '加拿大' },
  { id: 'au', label: '澳大利亚' },
] as const

export type AmStorefront = (typeof AM_STOREFRONTS)[number]['id']

export const isBuiltinAmEnabled = (): boolean =>
  settingState.setting['player.builtinAmApi'] === true

export const getAmStorefront = (): AmStorefront => {
  const value = String(settingState.setting['common.amStorefront'] ?? '').trim().toLowerCase()
  return AM_STOREFRONTS.some((item) => item.id === value) ? (value as AmStorefront) : 'cn'
}

export const getAmStorefrontLabel = (id: string): string =>
  AM_STOREFRONTS.find((item) => item.id === id)?.label ?? id.toUpperCase()

interface AmBuiltinConfig {
  endpoint: string
  prefetchUri: string
  userAgent: string
}

const KEY_CODES = [59, 48, 77, 2, 22, 0, 65, 7, 27, 17, 29, 86, 76, 177, 182, 177]
const IV_CODES = [69, 89, 32, 107, 42, 61, 120, 104, 111, 86, 95, 95, 65, 73, 73, 178]
const XOR_KEY = [61, 122, 17, 100, 43, 89, 70, 14]
const ARABIC_BLOB =
  'ٔدٖجٯح؞‌هٶؾة؆كز‌ؓٔىخٵإ٠‌ؿ٩ٿٴسٞؗ‌ٌؼ؊ٌٚٛ٘‌شٲ؎ؕ٩َ؝‌ٵ؂٬أٶ٦٥‌؝ٲص٦،ذً‌ْ؊ٺٔهؘث‌ٷٜ؞ٙ؅ٸ؞‌ؕفٳحٲّّ‌؛جلٮ؊ٟؾ‌كث؉ضؒك٢‌ْٔؔ؇٢ٌؼ‌٤ٖٿؖؒػټ‌؊ٟزٯ؞ؒه‌ٴجْ؆ٞٶ؇‌ٔؒشٟ؀٪ج‌ؠظٶةٖ؂ټ‌طجٌٲؑ٘ٗ‌ٮٲپعٳ؝و‌زنؒٶيٛ؎‌ٷرٸبؖټل‌ؠإِٱ؍اق‌؋،كؐٙ٫،‌و؄ؒٚس؜؛‌ٲ٭ي؛ىءٹ‌٩زفؘٟبؒ‌نغؑكلًٷ‌؈ٍؾ؂ظٓد‌ٞرٓ٬جؼٱ‌ٰؔا؛ؒؤٻ‌ّٓپخىظة‌٢ٍأءؠٿؖ‌ؔػ٘ؕأإٲ‌٨ط٭ُِٖة‌ؚ؉؁٪ٍَه‌د٢٫ؐكٷ؉‌ِؕ٘ؓٿ١ٍ‌ؖٳ؋٘؀ؼغ‌ٹ؝ٻّ١٭ؼ‌ًٍزْ؅ٳظ‌؉٧ټعٓ؉؝‌شٍٰؕٛؒ،‌٤ؒ٩٣ٓذه‌ٕـطذٻٱ؛‌٥طٟٯ؇٘؈‌صٗةٿخؔ٥‌ُبْ؅٥ؿٿ‌ً٘ؒٻ؉ٺذ‌دٚ٥ؙْص٭‌ؐ؂٘٤ؙ٥؇‌ٟر؇ٞ٧ؒؾ‌س٠؍؀٧ٌز‌ٞ؅ؚ؞ٷػ٫‌؝ن؜؛؛ؿٍ‌؅زٷ؝ه؟؊‌ؿٍٗ٠ؗـػ‌ٱإ؋؀ٓدؒ‌ؠپقٶٍٽب‌ٓ؃ٶ٫وآة‌آ٘؏ٷ٢٩ج‌لسٚؗ؎ٿ٭‌ز٣ص٥ءاُ‌ٞطقئٙٲش‌٠؉؎ٜءؙ٫‌ٲطهؼـرؙ‌خٻس'

const xorChars = (codes: number[], seed: number, step: number): string =>
  codes.map((code, index) => String.fromCharCode(code ^ (seed + index * step))).join('')

const NOISE_RE = /[\u200c\u200d]/g

let cachedConfig: AmBuiltinConfig | null = null

const decodeConfig = (): AmBuiltinConfig => {
  if (cachedConfig) return cachedConfig

  // 1) 阿拉伯字符 + 零宽噪声
  const arabic = ARABIC_BLOB.replace(NOISE_RE, '')
  // 2) XOR 还原 Base64 文本
  const bytes = new Uint8Array(arabic.length)
  for (let i = 0; i < arabic.length; i++) {
    bytes[i] = (arabic.charCodeAt(i) - 0x0600) ^ XOR_KEY[i % XOR_KEY.length]
  }
  let base64 = ''
  for (let i = 0; i < bytes.length; i++) base64 += String.fromCharCode(bytes[i])

  // 3) AES-CBC 解密
  const key = xorChars(KEY_CODES, 0x5a, 3)
  const iv = xorChars(IV_CODES, 0x37, 5)
  const plain = CryptoJS.AES.decrypt(
    CryptoJS.lib.CipherParams.create({ ciphertext: CryptoJS.enc.Base64.parse(base64) }),
    CryptoJS.enc.Utf8.parse(key),
    {
      iv: CryptoJS.enc.Utf8.parse(iv),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    }
  ).toString(CryptoJS.enc.Utf8)
  if (!plain) throw new Error('am builtin config decode failed')

  // 4) 迷你 VM：按 k/v 指令表拼接字符串
  const program = JSON.parse(plain) as { k?: string[]; v?: string[][] }
  if (!Array.isArray(program.k) || !Array.isArray(program.v)) {
    throw new Error('am builtin config program invalid')
  }
  const values: Record<string, string> = {}
  for (let i = 0; i < program.k.length; i++) {
    values[program.k[i]] = (program.v[i] ?? []).join('')
  }
  if (!values.e || !values.p || !values.u) throw new Error('am builtin config incomplete')
  cachedConfig = { endpoint: values.e, prefetchUri: values.p, userAgent: values.u }
  return cachedConfig
}

const request = async (params: Record<string, string>): Promise<Record<string, any>> => {
  const config = decodeConfig()
  const { body, statusCode } = await httpFetch(config.endpoint, {
    params,
    headers: { Accept: 'application/json', 'User-Agent': config.userAgent },
    timeout: 20000,
  }).promise
  if (statusCode < 200 || statusCode >= 300 || !body || typeof body !== 'object') {
    throw new Error(`内置 AM 接口响应异常 (${statusCode})`)
  }
  return body as Record<string, any>
}

const errorOf = (data: Record<string, any>, fallback: string): string => {
  const code = Number(data.code)
  if (Number.isFinite(code) && code !== 0 && code !== 200) {
    return String(data.msg || data.message || `${fallback} (${code})`)
  }
  return ''
}

export interface BuiltinAmUrlResult {
  url: string
  adamId: string
}

export const getBuiltinAmUrl = async (adamId: string): Promise<BuiltinAmUrlResult> => {
  const data = await request({ id: adamId, type: 'url' })
  const error = errorOf(data, '内置 AM 取流失败')
  if (error) throw new Error(error)
  const url = String(data.url ?? '')
  if (!/^https?:\/\//.test(url)) throw new Error('内置 AM 接口未返回有效播放地址')
  return { url, adamId: String(data.adamId ?? adamId) }
}

const flatTemplate = (data: Record<string, any>): string => {
  const out: Record<string, string> = {}
  for (const key of ['ctx', 'state', 'rcx', 'rax', 'rdx', 'r9', 'rbp']) {
    const value = data?.[key]
    if (value == null) throw new Error(`内置 AM 模板缺少字段 ${key}`)
    out[key] = String(value)
  }
  return JSON.stringify(out)
}

export const getBuiltinAmTemplate = async (musicId: string, uri: string): Promise<string> => {
  const data = await request({ id: musicId, type: 'key', uri })
  const error = errorOf(data, '内置 AM 模板获取失败')
  if (error) throw new Error(error)
  const payload = data.data && typeof data.data === 'object' ? data.data : data
  return flatTemplate(payload)
}

export const getBuiltinAmPrefetchTemplate = (): Promise<string> =>
  getBuiltinAmTemplate('0', decodeConfig().prefetchUri)

/** Apple 逐字 TTML；没有歌词时返回 null。 */
export const getBuiltinAmTtml = async (adamId: string): Promise<string | null> => {
  try {
    const data = await request({ id: adamId, type: 'lrc' })
    const lyrics = String(data.lyrics ?? '')
    return lyrics.includes('<tt') ? lyrics : null
  } catch (err: any) {
    log.warn(`am_builtin_lrc_fail id=${adamId} reason=${err?.message || 'unknown'}`)
    return null
  }
}
