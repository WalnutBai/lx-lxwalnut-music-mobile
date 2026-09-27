import { getMusicUrlIdentityError } from '../urlIdentity'

let passed = 0
let failed = 0

const assert = (condition: boolean, message: string) => {
  if (condition) {
    passed++
  } else {
    failed++
    console.error(`FAILED ${message}`)
  }
}

const ordinaryUrl = 'https://freetyst.nf.migu.cn/public/MP3_128_16_Stero/60054701923151339.mp3'

assert(
  getMusicUrlIdentityError('mg', '60054701923', ordinaryUrl) == null,
  '咪咕 URL 中的资源 ID 以前缀匹配当前 copyrightId'
)

const mismatch = getMusicUrlIdentityError('mg', '60054704101', ordinaryUrl)
assert(mismatch != null, 'Live 版不得接受普通版晴天的 URL')
assert(
  mismatch?.includes('60054704101') === true && mismatch.includes('60054701923151339'),
  '错歌错误包含期望与实际资源 ID'
)

assert(
  getMusicUrlIdentityError('mg', '60054704101', 'https://cdn.example.com/audio?id=opaque') == null,
  '无法从 URL 提取资源 ID 时不误杀'
)
assert(
  getMusicUrlIdentityError('tx', '60054704101', ordinaryUrl) == null,
  '咪咕资源 ID 规则不影响其他平台'
)

global.__musicUrlIdentityTestResult = { passed, failed }
console.log(`music URL identity: ${passed} passed, ${failed} failed`)
