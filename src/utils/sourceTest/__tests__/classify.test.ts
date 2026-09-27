import {
  buildDetectionResults,
  buildFullResults,
  extractQualitySizes,
  isEncryptedFormat,
  isRateLimitError,
  isValidMusicUrl,
  matchQualityBySize,
  pickHighestDetectedQuality,
  resolveUrlExt,
  summarizeFailure,
} from '../classify'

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

// ===== 大小提取 =====
{
  const { qualitySizes, qualitySizesNum } = extractQualitySizes({
    flac: { size: '10.5MB' },
    '320k': { size: '512KB' },
    '128k': { size: 'garbage' },
  })
  assertEq(qualitySizes, { flac: '10.5MB', '320k': '512KB', '128k': 'garbage' }, '大小字符串提取（仅按 size 存在）')
  assertEq(qualitySizesNum, { flac: 10.5, '320k': 0.5, '128k': 0 }, '大小数值转换（无法解析为 0）')
  assertEq(extractQualitySizes({}).qualitySizes, {}, '空元数据返回空对象')
}

// ===== URL 有效性 =====
{
  assert(isValidMusicUrl('http://cdn.com/a.mp3?x=1'), '普通 URL 有效')
  assert(!isValidMusicUrl('http://cdn.com/a.mp3?level=undefined'), 'level=undefined 无效')
  assert(!isValidMusicUrl('http://cdn.com/a.mp3?level=null'), 'level=null 无效')
  assert(!isValidMusicUrl('short'), '过短 URL 无效')
  assert(!isValidMusicUrl(undefined as any), '空 URL 无效')
}

// ===== 大小匹配档位 =====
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

// ===== 格式解析优先级 =====
{
  assertEq(resolveUrlExt('song.flac', 'http://x/a.mp3', ''), 'flac', 'Content-Disposition 文件名优先')
  assertEq(resolveUrlExt('', 'http://x/a.m4a?k=1', ''), 'm4a', 'URL 扩展名兜底')
  assertEq(resolveUrlExt('', 'http://x/a', 'ogg'), 'ogg', 'Content-Type 兜底')
  assertEq(resolveUrlExt('', 'http://x/a', ''), '未知', '全部缺失返回未知')
  assertEq(resolveUrlExt('song.txt', 'http://x/a.mp3', ''), 'mp3', '未知扩展名回退 URL')
}

// ===== 检测规则 =====
{
  const downgrade = buildDetectionResults({
    flac: { success: false, error: '不匹配，实际=320k', time: 1 },
    '320k': { success: true, time: 1 },
  })
  assertEq(downgrade.downgradeIssues, ['FLAC --> 320K'], '音质降级检测')

  const bug = buildDetectionResults({
    master: { success: false, error: '不匹配，实际=atmos', time: 1 },
    atmos: { success: false, error: '不匹配，实际=flac', time: 1 },
    flac: { success: true, time: 1 },
  })
  assert(bug.pluginBugIssues.length === 1, '插件档位错配 Bug 检测')
  const bugText = bug.pluginBugIssues[0].toLowerCase()
  assert(bugText.includes('master') && bugText.includes('atmos') && bugText.includes('flac'), '插件 Bug 文案含三段档位')

  const typeDowngrade = buildDetectionResults({
    flac: { success: false, error: '不匹配，实际=320k', time: 1, actualFormat: 'aac' },
  })
  assertEq(typeDowngrade.typeDowngradeWarnings, ['FLAC --> aac'], '类型降级检测（无损档位下发 aac）')

  const clean = buildDetectionResults({ flac: { success: true, time: 1 } })
  assertEq(clean.downgradeIssues.length + clean.pluginBugIssues.length + clean.typeDowngradeWarnings.length, 0, '全通过无告警')
}

// ===== 全量结果归类统计 =====
{
  const qr: any = {}
  for (const q of ['master', 'atmos_plus', 'atmos', 'hires']) {
    qr[q] = { success: true, time: 1, actualFormat: 'flac' }
  }
  qr['flac'] = { success: false, error: '加密格式(mflac)，该文件无法播放', time: 1, encrypted: true, encryptedExt: 'mflac' }
  qr['320k'] = { success: false, error: '疑似flac，实际=疑似flac', time: 1, suspected: 'flac' }
  qr['128k'] = { success: false, error: '不匹配，实际=320k', time: 1, actualFormat: 'mp3' }

  const { fullResults, fullStats } = buildFullResults(qr)
  assertEq(fullStats, { pass: 4, warn: 3, error: 0 }, '通过/警告/错误统计')
  assertEq(fullResults['flac'].actual, '加密 mflac', '加密归类为警告文案')
  assertEq(fullResults['flac'].category, 'warn', '加密为警告')
  assertEq(fullResults['320k'].actual, '疑似FLAC', '疑似归类为警告文案')
  assertEq(fullResults['128k'].actual, '音质降级 320K', '实际音质降级文案')
  assertEq(fullResults['128k'].category, 'warn', '音质降级为警告')
}

{
  const qr: any = {
    master: { success: false, error: '请求频率超限', time: 1 },
    '320k': { success: false, error: '403 Forbidden', time: 1 },
    flac: { success: false, error: 'URL无效', time: 1 },
    hires: { success: false, error: '未知的奇怪错误', time: 1 },
    '128k': { success: false, error: '接口请求失败', time: 1 },
  }
  const { fullResults, fullStats } = buildFullResults(qr)
  assertEq(fullStats, { pass: 0, warn: 0, error: 7 }, '错误类全部归 error（含 2 档未测试）')
  assertEq(fullResults['master'].category, 'error', '限流为错误')
  assertEq(fullResults['320k'].category, 'error', '权限为错误')
  assertEq(fullResults['flac'].category, 'error', 'URL无效为错误')
  assertEq(fullResults['hires'].category, 'error', '未知错误兜底为错误')
  assertEq(fullResults['128k'].category, 'error', 'API失败为错误')
  assertEq(fullResults['atmos_plus'].actual, '未测试', '缺省档位记为未测试')
}

// ===== 最高音质裁定 =====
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

  assertEq(pickHighestDetectedQuality({}), { quality: null, isSuspected: false }, '空检测结果返回 null')
}

// ===== 失败原因汇总 =====
{
  assertEq(summarizeFailure(['请求失败', 'Error'], []), '接口挂了', '接口失败汇总')
  assertEq(summarizeFailure(['403 Forbidden'], []), '接口返回全部数据不可用(403)', '403 汇总')
  assertEq(summarizeFailure(['不匹配，实际=flac 大小: 0.00MB', '不匹配 大小: 0.00MB'], []), '接口返回全部数据不可用', '全 0 大小汇总')
  assertEq(summarizeFailure(['Cannot read property x of undefined'], []), '不支持该平台', '插件异常汇总')
  assertEq(summarizeFailure(['too many requests'], []), '请求被高频拦截了', '限流汇总')
  assertEq(summarizeFailure(['err'], ['FLAC --> 404']), '接口返回全部数据不可用(404)', '404 汇总')
}

// ===== 工具函数 =====
{
  assert(isEncryptedFormat('mflac'), 'mflac 是加密格式')
  assert(isEncryptedFormat('mp3') === false, 'mp3 非加密格式')
  assert(isRateLimitError('请求频率超限，请稍后重试'), '限流关键词命中')
  assert(isRateLimitError('普通错误') === false, '普通错误不限流')
}

console.log(`\n===== 分配层测试完成：通过 ${passed}，失败 ${failed} =====`)
;(globalThis as any).__testResult = { passed, failed }
