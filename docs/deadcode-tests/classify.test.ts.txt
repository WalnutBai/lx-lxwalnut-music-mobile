import {
  buildDetectionResults,
  buildFullResults,
  classifyPlayability,
  extractQualitySizes,
  inferReason,
  isEncryptedFormat,
  isRateLimitError,
  isValidMusicUrl,
  matchQualityBySize,
  pickHighestDetectedQuality,
  resolveUrlExt,
  summarizeFailure,
} from '../classify'
import {
  MIN_SCORE_NAME_ONLY,
  MIN_SCORE_WITH_SINGER,
  minScoreFor,
  normalizeText,
  parseKeyword,
  scoreSong,
} from '../matchSong'

let passed = 0
let failed = 0

function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++
  } else {
    failed++
    console.error(`FAILED ${msg}`)
  }
}

function assertEq(actual: unknown, expected: unknown, msg: string) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a === e) {
    passed++
  } else {
    failed++
    console.error(`FAILED ${msg} expected=${e} actual=${a}`)
  }
}

{
  const { qualitySizes, qualitySizesNum } = extractQualitySizes({
    flac: { size: '10.5MB' },
    '320k': { size: '512KB' },
    '128k': { size: 'garbage' },
  })
  assertEq(
    qualitySizes,
    { flac: '10.5MB', '320k': '512KB', '128k': 'garbage' },
    '大小字符串提取（仅按 size 存在）'
  )
  assertEq(qualitySizesNum, { flac: 10.5, '320k': 0.5, '128k': 0 }, '大小数值转换（无法解析为 0）')
  assertEq(extractQualitySizes({}).qualitySizes, {}, '空元数据返回空对象')
}

{
  assert(isValidMusicUrl('http://cdn.com/a.mp3?x=1'), '普通 URL 有效')
  assert(!isValidMusicUrl('http://cdn.com/a.mp3?level=undefined'), 'level=undefined 无效')
  assert(!isValidMusicUrl('http://cdn.com/a.mp3?level=null'), 'level=null 无效')
  assert(!isValidMusicUrl('short'), '过短 URL 无效')
  assert(!isValidMusicUrl(undefined as any), '空 URL 无效')
}

{
  const hit = matchQualityBySize(10, { flac: 10, '320k': 5 }, 0)
  assertEq(hit.matchedQuality, 'flac', '唯一精确命中')
  assertEq(hit.closestQuality, null, '精确命中时无疑似')

  const multi = matchQualityBySize(10, { flac: 10, '320k': 5 }, 5)
  assertEq(multi.matchedQuality, null, '容差内多档命中不确认')
  assertEq(multi.matchedQualities, ['flac', '320k'], '多档命中列表')

  const near = matchQualityBySize(9.6, { flac: 10 }, 0)
  assertEq(near.matchedQuality, null, '未精确命中不确认')
  assertEq(near.closestQuality, 'flac', '接近档位记为疑似')

  const far = matchQualityBySize(1, { flac: 10 }, 0)
  assertEq(far.matchedQuality, null, '远离档位不确认')
  assertEq(far.closestQuality, null, '远离档位无疑似')
}

{
  assertEq(
    resolveUrlExt('song.flac', 'http://x/a.mp3', ''),
    'flac',
    'Content-Disposition 文件名优先'
  )
  assertEq(resolveUrlExt('', 'http://x/a.m4a?k=1', ''), 'm4a', 'URL 扩展名兜底')
  assertEq(resolveUrlExt('', 'http://x/a', 'ogg'), 'ogg', 'Content-Type 兜底')
  assertEq(resolveUrlExt('', 'http://x/a', ''), '未知', '全部缺失返回未知')
  assertEq(resolveUrlExt('song.txt', 'http://x/a.mp3', ''), 'mp3', '未知扩展名回退 URL')
  assertEq(resolveUrlExt('', 'http://x/a.nac?vkey=1', ''), 'nac', 'QQ 加密变体 .nac 也能认出')
  assertEq(resolveUrlExt('song.mgg1', 'http://x/a', ''), 'mgg1', '加密扩展名从文件名认出')
}

{
  assertEq(classifyPlayability('mflac'), '加密容器(mflac)', '加密容器判不可播')
  assertEq(classifyPlayability('MGG'), '加密容器(mgg)', '扩展名大小写归一')
  assertEq(classifyPlayability('html'), '非音频内容(html)', '风控页判非音频')
  assertEq(classifyPlayability('mp3'), null, '普通音频可播')
  assertEq(classifyPlayability(''), null, '空扩展名不判不可播')
  assertEq(classifyPlayability('未知'), null, '未知扩展名不判不可播')
}

{
  assertEq(
    inferReason({ success: false, time: 1, reason: 'anti-theft', error: '任意文案' }),
    'anti-theft',
    '结构化 reason 优先'
  )
  assertEq(
    inferReason({ success: false, time: 1, error: '请求频率超限，请稍后重试' }),
    'rate-limit',
    '限流兜底'
  )
  assertEq(
    inferReason({ success: false, time: 1, error: '加密格式(mflac)，该文件无法播放' }),
    'unplayable',
    '加密兜底'
  )
  assertEq(
    inferReason({ success: false, time: 1, error: '无法获取文件大小，验证跳过' }),
    'no-size',
    '无法验证兜底'
  )
  assertEq(
    inferReason({ success: false, time: 1, error: '403 Forbidden' }),
    'permission',
    '权限兜底'
  )
  assertEq(
    inferReason({ success: false, time: 1, error: 'URL无效' }),
    'url-invalid',
    'URL 无效兜底'
  )
}

{
  const downgrade = buildDetectionResults({
    flac: { success: false, time: 1, actualQuality: '320k', matchedQuality: '320k' },
    '320k': { success: true, time: 1 },
  })
  assertEq(downgrade.downgradeIssues, ['FLAC --> 320K'], '音质降级检测')

  const suspectedDowngrade = buildDetectionResults({
    flac: { success: false, time: 1, suspected: '320k' },
  })
  assertEq(suspectedDowngrade.downgradeIssues, ['FLAC --> 疑似320K'], '疑似降级文案带"疑似"')

  const bug = buildDetectionResults({
    master: { success: false, time: 1, actualQuality: 'atmos' },
    atmos: { success: false, time: 1, actualQuality: 'flac' },
    flac: { success: true, time: 1 },
  })
  assert(bug.pluginBugIssues.length === 1, '插件档位错配 Bug 检测')
  const bugText = bug.pluginBugIssues[0].toLowerCase()
  assert(
    bugText.includes('master') && bugText.includes('atmos') && bugText.includes('flac'),
    '插件 Bug 文案含三段档位'
  )

  const typeDowngrade = buildDetectionResults({
    flac: { success: false, time: 1, actualQuality: '320k', actualFormat: 'aac' },
  })
  assertEq(
    typeDowngrade.typeDowngradeWarnings,
    ['FLAC --> aac'],
    '类型降级检测（无损档位下发 aac）'
  )

  const clean = buildDetectionResults({ flac: { success: true, time: 1 } })
  assertEq(
    clean.downgradeIssues.length +
      clean.pluginBugIssues.length +
      clean.typeDowngradeWarnings.length,
    0,
    '全通过无告警'
  )
}

{
  const qr: any = {}
  for (const q of ['master', 'atmos_plus', 'atmos', '320k']) {
    qr[q] = { success: true, time: 1, actualFormat: 'flac' }
  }
  qr['flac'] = {
    success: false,
    time: 1,
    reason: 'unplayable',
    error: '加密格式(mflac)，该文件无法播放',
    encrypted: true,
    encryptedExt: 'mflac',
    actualFormat: 'mflac',
  }
  qr['hires'] = {
    success: false,
    time: 1,
    reason: 'mismatch',
    error: '不匹配，实际=flac',
    actualQuality: 'flac',
    matchedQuality: 'flac',
    actualFormat: 'flac',
  }
  qr['128k'] = {
    success: false,
    time: 1,
    reason: 'no-match',
    error: '无法匹配任何档位',
    suspected: 'flac',
  }

  const { fullResults, fullStats } = buildFullResults(qr)
  assertEq(fullStats.pass, 4, '通过 4 档')
  assertEq(fullStats.downgrade, 1, '降级 1 档')
  assertEq(fullStats.warn, 2, '警告 2 档（加密 + 疑似）')
  assertEq(fullStats.error, 0, '错误 0 档')
  assertEq(fullStats.unavailable, 0, '全部拿得到文件 → 不可用 0')
  assertEq(fullResults['flac'].actual, '格式加密 mflac', '加密归类为警告文案')
  assertEq(fullResults['flac'].bucket, 'warn', '加密为警告')
  assertEq(fullResults['128k'].actual, '疑似FLAC', '疑似归类为警告文案')
  assertEq(fullResults['hires'].actual, '降级 FLAC', '实际音质降级文案')
  assertEq(fullResults['hires'].bucket, 'downgrade', '音质降级进降级桶')
}

{
  const qr: any = {
    '128k': {
      success: false,
      time: 1,
      reason: 'mismatch',
      actualQuality: '320k',
      matchedQuality: '320k',
    },
  }
  const { fullResults, fullStats } = buildFullResults(qr)
  assertEq(fullResults['128k'].bucket, 'warn', '请求 128K 拿到 320K → 警告而非降级')
  assertEq(fullResults['128k'].actual, '实际 320K', '越档下发文案如实写实际档')
  assertEq(fullStats.downgrade, 0, '越档下发不计入降级桶')
}

{
  const qr: any = {
    master: {
      success: false,
      time: 1,
      reason: 'unplayable',
      encrypted: true,
      encryptedExt: 'mgg',
      actualFormat: 'mgg',
      actualQuality: '320k',
      matchedQuality: '320k',
    },
  }
  const { fullResults } = buildFullResults(qr)
  const entry = fullResults['master']
  assert(entry.buckets.includes('warn'), '加密档进警告桶')
  assert(entry.buckets.includes('downgrade'), '同时命中更低档 → 同时进降级桶')
  assert(
    entry.actual.includes('格式加密 mgg') && entry.actual.includes('降级 320K'),
    '两桶文案都保留'
  )
}

{
  const qr: any = {
    master: { success: false, time: 1, reason: 'rate-limit', error: '请求频率超限' },
    '320k': { success: false, time: 1, reason: 'permission', error: '403 Forbidden' },
    flac: { success: false, time: 1, reason: 'url-invalid', error: 'URL无效' },
    hires: { success: false, time: 1, error: '未知的奇怪错误' },
    '128k': { success: false, time: 1, reason: 'api', error: '接口请求失败' },
  }
  const { fullResults, fullStats } = buildFullResults(qr)
  assertEq(fullStats.error, 7, '错误类全部归 error（含 2 档未测试）')
  assertEq(fullStats.unavailable, 7, '7 档都拿不到可用文件')
  assertEq(fullResults['master'].bucket, 'error', '限流为错误')
  assertEq(fullResults['320k'].actual, '无权限（403）', '权限文案归一')
  assertEq(fullResults['atmos_plus'].actual, '未测试', '缺省档位记为未测试')
}

{
  const qr: any = {
    flac: { success: true, time: 1, actualFormat: 'flac' },
    '320k': { success: false, time: 1, reason: 'no-size', error: '无法获取文件大小，验证跳过' },
  }
  const { fullResults } = buildFullResults(qr)
  assertEq(fullResults['flac'].actual, 'FLAC', '通过档文案就是档位名')
  assertEq(fullResults['320k'].actual, '无法获取文件大小，验证跳过', '无大小档保留原始原因')
  assertEq('unsupported' in fullResults['320k'], false, '不再有 unsupported 字段')
}

{
  const plain = pickHighestDetectedQuality({
    '320k': { url: 'u', time: 1 },
    flac: { url: 'u', time: 1 },
  })
  assertEq(plain, { quality: 'flac', isSuspected: false }, '非疑似按优先级取最高')

  const suspected = pickHighestDetectedQuality({
    suspected_flac: { url: 'u', time: 1 },
  })
  assertEq(suspected, { quality: 'flac', isSuspected: true }, '疑似档位可被采纳')

  const mixed = pickHighestDetectedQuality({
    suspected_hires: { url: 'u', time: 1 },
    flac: { url: 'u', time: 1 },
  })
  assertEq(mixed, { quality: 'hires', isSuspected: true }, '疑似高优先级覆盖确认低档')

  assertEq(
    pickHighestDetectedQuality({}),
    { quality: null, isSuspected: false },
    '空检测结果返回 null'
  )
}

{
  assertEq(summarizeFailure(['请求失败', 'Error'], []), '接口挂了', '接口失败汇总')
  assertEq(summarizeFailure(['403 Forbidden'], []), '接口返回全部数据不可用(403)', '403 汇总')
  assertEq(
    summarizeFailure(['不匹配，实际=flac 大小: 0.00MB', '不匹配 大小: 0.00MB'], []),
    '接口返回全部数据不可用',
    '全 0 大小汇总'
  )
  assertEq(
    summarizeFailure(['Cannot read property x of undefined'], []),
    '不支持该平台',
    '插件异常汇总'
  )
  assertEq(summarizeFailure(['too many requests'], []), '请求被高频拦截了', '限流汇总')
  assertEq(summarizeFailure(['err'], ['FLAC --> 404']), '接口返回全部数据不可用(404)', '404 汇总')
}

{
  assertEq(parseKeyword('晴天 - 周杰伦'), { name: '晴天', singer: '周杰伦' }, '拆 歌名 - 歌手')
  assertEq(parseKeyword('晴天'), { name: '晴天', singer: '' }, '无歌手只按歌名')
  assertEq(parseKeyword(' - 周杰伦'), { name: '- 周杰伦', singer: '' }, '空歌名不拆')

  assertEq(normalizeText(' 晴天 (Live)！'), '晴天live', '归一化去标点/空格/大小写')

  const parsed = { name: '晴天', singer: '周杰伦' }
  assertEq(
    scoreSong({ name: '晴天', singer: '周杰伦' }, parsed),
    { score: 100, label: '歌名+歌手' },
    '歌名歌名全中 100 分'
  )
  assertEq(
    scoreSong({ name: '晴天', singer: '周杰伦、杨瑞代' }, parsed).label,
    '歌名+歌手',
    '多歌手里有一位对上即算全中'
  )
  assertEq(scoreSong({ name: '晴天', singer: '其他歌手' }, parsed).score, 0, '歌手不符直接弃用')
  assertEq(
    scoreSong({ name: '少女A', singer: '周杰伦' }, parsed).score,
    0,
    '歌名不符直接弃用（即使歌手对）'
  )
  assertEq(
    scoreSong({ name: '晴天 (Live)', singer: '周杰伦' }, parsed),
    { score: 80, label: '歌名+歌手' },
    '括号/版本差异按"包含"记 80 分，仍超过阈值'
  )
  assertEq(
    scoreSong({ songName: '晴天', artist: '周杰伦' }, { name: '晴天', singer: '' }),
    { score: 60, label: '歌名' },
    '只给歌名时 60 分'
  )
  assertEq(
    scoreSong({ name: '晴天', artists: [{ name: '周杰伦' }] }, parsed).label,
    '歌名+歌手',
    'artists 数组同样能取到歌手'
  )

  assertEq(minScoreFor({ name: 'a', singer: '' }), MIN_SCORE_NAME_ONLY, '只歌名阈值')
  assertEq(minScoreFor({ name: 'a', singer: 'b' }), MIN_SCORE_WITH_SINGER, '有歌手阈值')
}

{
  assert(isEncryptedFormat('mflac'), 'mflac 是加密格式')
  assert(isEncryptedFormat('mp3') === false, 'mp3 非加密格式')
  assert(isRateLimitError('请求频率超限，请稍后重试'), '限流关键词命中')
  assert(isRateLimitError('普通错误') === false, '普通错误不限流')
}

console.log(`\n===== 分配层测试完成：通过 ${passed}，失败 ${failed} =====`)
;(globalThis as any).__testResult = { passed, failed }
