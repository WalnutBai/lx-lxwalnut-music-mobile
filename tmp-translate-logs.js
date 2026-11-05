const fs = require('fs')
const path = require('path')

const ROOTS = ['src', 'scripts', 'publish']
const SKIP = [
  /node_modules/,
  /\.min\.js$/,
  /lang[\\/]/,
  /\.d\.ts$/,
  /tmp-extract-log-strings/,
  /tmp-translate-logs/,
]

const CALL_RE =
  /(console\.(?:log|warn|error|info|debug)|(?<![\w.$])log\.(?:info|warn|error)|(?<![\w$])(?:playerLog|preloadLog|searchLog|txLog|webDAVLog|audioFxLog|pluginLog|devLog|sourceTestLog|webPlayerLog|drawerLog|bootLog|logError|logLocateInfo|logLocateFail|logPlayback|emitXiaomiSeekTrace)\s*\()/

const CJK = /[\u4e00-\u9fff]/
const LITERAL_RE = /'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"|`([^`\\]*(?:\\.[^`\\]*)*)`/g
const EMOJI_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}\u{2049}\u{203C}\u{2139}]/gu

const DICT = [
  ['[歌手弹窗][头像]', '[ARTIST_MODAL][avatar]'],
  ['[歌手弹窗][弹窗]', '[ARTIST_MODAL][modal]'],
  ['[歌手弹窗][按名搜索]', '[ARTIST_MODAL][search_by_name]'],
  ['[歌手弹窗]', '[ARTIST_MODAL]'],
  ['[按名搜索]', '[search_by_name]'],
  ['[缓存追踪#1]', '[PLAYER][cache]'],
  ['[歌单详情', '[LIST][detail'],
  ['[歌单加载]', '[LIST][load]'],
  ['[播放门控]', '[PLAYER][gate]'],
  ['[音源路由]', '[PLUGIN][route]'],
  ['[调试面板]', '[UI][debug]'],
  ['[听歌统计]', '[PLAYER][stats]'],
  ['[Home.back]', '[UI][home_back]'],
  ['[侧栏背景]', '[UI][drawer_bg]'],
  ['[页面背景]', '[UI][page_bg]'],
  ['[数据修复]', '[APP][data_fix]'],
  ['[全屏计数]', '[UI][fullscreen_count]'],
  ['[DownQueue]', '[DOWNLOAD][queue]'],
  ['[BatchDownload]', '[DOWNLOAD][batch]'],
  ['[Download]', '[DOWNLOAD][file]'],
  ['[KuGou]', '[KUGOU]'],
  ['[KgLogin]', '[KG_LOGIN]'],
  ['[KgLike]', '[KG_LIKE]'],
  ['[小爱拖动]', '[XIAOAI][seek]'],
  ['[歌词]', '[LYRIC][parse]'],
  ['[播放]', '[PLAYER][play]'],
  ['[Player]', '[PLAYER][player]'],
  ['[Font]', '[UI][font]'],
  ['[AppExit]', '[APP][exit]'],
  ['[wy 歌单详情]', '[WY][playlist_detail]'],
  ['[TX_BATCH_ADD]', '[TX][batch_add]'],
  ['[头像]', '[avatar]'],
  ['[弹窗]', '[modal]'],

  ['最终URL', 'finalUrl'],
  ['来源=', 'source='],
  ['明细=', 'detail='],
  ['关键词=', 'keyword='],
  ['候选数=', 'candidateCount='],
  ['候选=', 'candidates='],
  ['搜索结果为空', 'search result empty'],
  ['未命中', 'no match'],
  ['命中=', 'hit='],
  ['无同 id 歌手', 'no artist with the same id'],
  ['同 id 命中但无 picUrl', 'id matched but picUrl missing'],
  ['走二级兜底：歌手详情接口', 'fallback to artist detail api'],
  ['拼不了直链', 'cannot build direct url'],
  ['按 mid 拼直链', 'build direct url from mid'],
  ['待回填头像的歌手=', 'artists pending avatar fill='],
  ['回填成功(搜索)', 'avatar filled (search)'],
  ['回填成功(详情接口)', 'avatar filled (detail api)'],
  ['回填失败', 'avatar fill failed'],
  ['搜索回填未拿到图', 'avatar fill from search returned no image'],
  ['搜索无命中', 'no search hit'],
  ['保留名字占位进弹窗（选中时提示）', 'keep name as placeholder in modal'],
  ['但与已有歌手重复，跳过（不重复展示）', 'but duplicated with an existing artist, skipped'],
  ['假 id 补全成功', 'fake id resolved'],
  ['假 id 补全失败', 'fake id resolve failed'],
  ['真实歌手=', 'realArtist='],
  ['原生 artists 不可用', 'native artists unavailable'],
  ['按 singer 拆名搜索补全', 'fallback to split singer name search'],
  ['歌曲搜索兜底提取歌手=', 'song search fallback extracted artists='],
  ['歌曲搜索兜底未提取到任何歌手', 'song search fallback extracted no artist'],
  ['中止：解析不到任何可用歌手', 'aborted: no usable artist resolved'],
  ['原生 artists 与搜索补全都失败', 'both native artists and search fallback failed'],
  ['用户点击歌手区', 'user tapped artist area'],
  ['原生artists=', 'nativeArtists='],
  ['原生 artists 过滤假 id 后可用=', 'native artists usable after filtering fake ids='],
  ['位 id 无效被过滤=', ' artists had invalid id and were filtered='],
  ['按名搜索补全', 'fill by name search'],
  ['收到展示请求：歌手数=', 'show requested: artistCount='],
  ['用户选定歌手', 'user picked artist'],
  ['加载失败（弹窗内显示占位图标）', 'load failed, placeholder shown in modal'],
  ['详情页统一弹窗(forceSelector)', 'detail page unified modal (forceSelector)'],
  ['多位歌手', 'multiple artists'],
  ['单歌手直跳', 'single artist direct jump'],
  ['用户选中的歌手无有效 id（占位项）', 'selected artist has no valid id (placeholder)'],
  ['提示后不跳转', 'no navigation after notice'],
  ['请求异常', 'request error'],

  ['滑块验证回调:', 'slider captcha callback:'],
  ['滑块回调原始数据:', 'slider raw callback data:'],
  ['提交验证结果...', 'submit captcha result...'],
  ['脚本加载失败:', 'script load failed:'],
  ['验证失败, ret=', 'captcha failed, ret='],
  ['未知回调类型:', 'unknown callback type:'],
  ['验证码发送成功', 'captcha sent'],
  ['需要滑块验证, ssaCode:', 'slider captcha required, ssaCode:'],
  ['歌单歌曲 hash 列表:', 'playlist song hash list:'],
  ['选中歌曲 hash:', 'selected song hash:'],
  ['查找歌曲:', 'find song:'],
  ['找到歌曲:', 'song found:'],

  ['用户/应用主动退出', 'user/app requested exit'],
  ['主题字体注册失败', 'theme font register failed'],
  ['平台固定插件', 'pinned platform plugin'],
  ['不支持', 'unsupported'],
  ['已回退到默认插件', 'fell back to default plugin'],
  ['用户插件尚未就绪，开始等待（上限', 'user plugin not ready, waiting (limit'],
  ['插件已就绪，实际等待', 'plugin ready, waited'],
  ['插件等待失败（初始化失败或超时），交给失败策略', 'plugin wait failed, delegated to failure policy'],
  ['本地代理已启动', 'local proxy started'],
  ['本地代理启动失败', 'local proxy start failed'],
  ['注入脚本失败', 'inject script failed'],
  ['WebDAV歌曲', 'webdav song'],
  ['WebDAV直链', 'webdav direct url'],
  ['WebDAV URL无效', 'webdav url invalid'],
  ['WebDAV获取URL失败', 'webdav get url failed'],
  ['开始获取在线播放地址', 'start fetching online play url'],
  ['获取到URL', 'got url'],
  ['URL为空或过短', 'url empty or too short'],
  ['获取异常', 'fetch error'],
  ['取URL', 'fetch url'],
  ['代理', 'proxy'],
  ['成功', 'success'],
  ['失败', 'failed'],

  ['缓存开启', 'cache on'],
  ['缓存关闭', 'cache off'],
  ['播放器缓存配置', 'player cache config'],
  ['套用音频效果跳过：模块未就绪', 'apply audio fx skipped: module not ready'],
  ['套用音频效果失败（已忽略，不影响播放器初始化）:', 'apply audio fx failed, ignored:'],
  ['通知被清除（用户划掉或系统清理）→ 仅暂停播放，不退出应用', 'notification dismissed -> pause only'],
  ['数据加载失败', 'data load failed'],
  ['摘要:', 'summary:'],
  ['入口 nav=', 'entry nav='],
  ['栈顶OK=', 'stackTopOk='],
  ['在线歌单组=', 'onlinePlaylistGroup='],
  ['距上次返回=', 'sinceLastBack='],
  ['用户图/主题图(uri)', 'user image or theme image (uri)'],
  ['预设主题内置图(require)', 'preset theme builtin image (require)'],
  ['无(null)', 'none (null)'],
  ['非标准形状', 'non-standard shape'],
  ['首缺 meta.songId', ' items missing meta.songId'],
  ['→ 封面与播放都会失效', '-> cover and playback will break'],
  ['为空（', 'is empty ('],
  ['）→ 界面该区块不会出现', ') -> this block will not render'],
  ['无榜 id → 「新歌速递」不会出现', 'no board id -> new song feed will not render'],
  ['按可用字段加载', 'load with available fields'],

  ['播放器长按被忽略', 'player long press ignored'],
  ['（无列表或下载列表不支持定位）', ', no list or download list does not support locate'],
  ['小米登录: 页面导航状态变化:', 'xiaomi login: page nav state change:'],
  ['小米登录: 用户手动点击获取Cookie', 'xiaomi login: user tapped get cookie'],
  ['小米登录: CookieManager captured cookies:', 'xiaomi login: cookie manager captured cookies:'],
  ['小米登录: Cookie获取失败:', 'xiaomi login: get cookie failed:'],
  ['小米登录: 用户点击退出登录', 'xiaomi login: user tapped logout'],
  ['小米登录: 退出登录失败:', 'xiaomi login: logout failed:'],
  ['修正source:', 'fixed source:'],
  ['共修正', 'total fixed'],
  ['首歌曲的source字段', ' songs source field'],

  ['启动任务', 'start task'],
  ['任务结束', 'task finished'],
  ['队列长度=', 'queueLength='],
  ['最大并发=', 'maxConcurrent='],
  ['歌名=', 'name='],
  ['音源=', 'source='],
  ['音质=', 'quality='],
  ['剩余队列=', 'queueLeft='],
  ['取得URL', 'got url'],
  ['url是否有效=', 'urlValid='],
  ['(空)', '(empty)'],
  ['URL 扩展名(', 'url extension ('],
  ['不一致，使用真实扩展名下载', 'mismatch, download with real extension'],
  ['开始批量下载', 'batch download start'],
  ['传入歌曲数量=', 'inputSongCount='],
  ['列表id样本=', 'listIdSample='],
  ['批量添加完成', 'batch add done'],
  ['当前队列长度=', 'currentQueueLength='],

  ['无播放意图（暂停态下的 seek / 缓冲），不启动加载超时、不显示加载文案', 'no play intent (seek or buffer while paused), skip load timeout'],
  ['主行=', 'mainLines='],
  ['空白行=', 'blankLines='],
  ['逐字行=', 'wordLines='],
  ['前5行=', 'first5='],
  ['主歌词字符=', 'lyricChars='],
  ['翻译=', 'translation='],
  ['罗马音=', 'romaji='],
  ['逐字=', 'wordByWord='],
  ['拉取失败', 'fetch failed'],
  ['发起拉取', 'start fetch'],
  ['上游页=', 'upstreamPage='],
  ['命中本地缓存', 'local cache hit'],
  ['条数=', 'count='],
  ['更新歌单开始', 'update playlist start'],

  ['未安装，跳过。', 'not installed, skipped.'],
  ['已应用过，跳过。', 'already applied, skipped.'],
  ['已应用，跳过。', 'already applied, skipped.'],
  ['未找到预期片段，跳过（库版本可能已变更）：', 'expected snippet not found, skipped:'],
  ['未找到预期片段，跳过（react-native-video 版本可能变了）。', 'expected snippet not found, skipped.'],
  ['未找到预期片段，跳过该片段（RNN 版本可能已变更）：', 'expected snippet not found, skipped:'],
  ['未找到预期片段，跳过一项：', 'expected snippet not found, skipped one:'],
  ['未找到预期片段，跳过。', 'expected snippet not found, skipped.'],
  ['未找到预期的 openDocument 回调。', 'expected openDocument callback not found.'],
  ['已打补丁。', 'patched.'],
  ['FastImageViewWithUrl.java 已打补丁。', 'FastImageViewWithUrl.java patched.'],
  ['已添加 Android 系统文件选择器多选回传。', 'android file picker multi-select result added.'],
  ['配置内容与预期不符，未修改。', 'config mismatch, unchanged.'],
  ['已移除 RN 0.73 不支持的 dependency.hooks。', 'removed dependency.hooks unsupported by RN 0.73.'],
  ['已保持 showNavigationBar 的 edge-to-edge。', 'showNavigationBar edge-to-edge kept.'],
  ['全部补丁处理完毕。', 'all patches processed.'],
  ['旧注入未完全清除，中止 java 補丁以免重复，请检查 MetadataManager.java。', 'old injection not fully cleared, java patch aborted to avoid duplication, check MetadataManager.java.'],
  ['已为原生全屏 Dialog 补上挖孔适配。', 'native fullscreen dialog cutout adaptation added.'],
  ['已修复 @react-native-community/slider 的 falsy value bug。', 'fixed @react-native-community/slider falsy value bug.'],
  ['无需修改（片段已变更或未匹配）。', 'nothing to change, snippet changed or unmatched.'],
  ['日志更新完成~', 'log updated'],

  ['获取日推失败，正在进行第', 'get daily recommend failed, retry'],
  ['保存风格化标签失败，正在进行第', 'save stylized tag failed, retry'],
  ['获取风格化推荐失败，正在进行第', 'get stylized recommend failed, retry'],
  ['获取相似歌曲失败 (尝试', 'get similar songs failed (attempt'],
  ['获取相似歌曲失败 (已达最大重试次数)', 'get similar songs failed (max retries reached)'],
  ['获取心动模式列表失败，正在进行第', 'get heart mode list failed, retry'],
  ['获取歌词失败 (已达最大重试次数):', 'get lyric failed (max retries reached):'],
  ['获取歌词失败，将在200ms后进行第', 'get lyric failed, retry in 200ms, attempt'],
  ['获取歌曲详情失败，正在进行第', 'get song detail failed, retry'],
  ['搜索错误，准备重试:', 'search error, retry:'],
  ['次数:', 'times:'],
  ['获取歌曲', 'get song'],
  ['音质信息失败:', 'quality info failed:'],
  ['weapi 主端点失败（code=', 'weapi primary endpoint failed (code='],
  ['），改走 linux/forward 兜底', '), fallback to linux/forward'],
  ['weapi 主端点异常：', 'weapi primary endpoint error:'],
  ['linux/forward 兜底也失败（code=', 'linux/forward fallback also failed (code='],
  ['linux/forward 兜底异常：', 'linux/forward fallback error:'],
  ['渲染失败：', 'render failed:'],
  ['收到展示请求', 'show requested'],
  ['次重试...', 'retries...'],
]

const PUNCT = [
  ['：', ':'],
  ['，', ', '],
  ['。', '.'],
  ['（', ' ('],
  ['）', ')'],
  ['「', '"'],
  ['」', '"'],
  ['；', '; '],
  ['！', '!'],
  ['？', '?'],
  ['、', ', '],
]

const sorted = DICT.slice().sort((a, b) => b[0].length - a[0].length)

const translate = (value) => {
  let out = value.replace(EMOJI_RE, '')
  for (const [zh, en] of sorted) if (out.includes(zh)) out = out.split(zh).join(en)
  for (const [zh, en] of PUNCT) if (out.includes(zh)) out = out.split(zh).join(en)
  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+([,;:.])/g, '$1')
}

const stripLiterals = (line) =>
  line
    .replace(LITERAL_RE, "''")
    .replace(/\/\/.*$/, '')
    .replace(/\/\*.*?\*\//g, '')

const files = []
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (SKIP.some((re) => re.test(full))) continue
    if (entry.isDirectory()) walk(full)
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(full)
  }
}
for (const root of ROOTS) if (fs.existsSync(root)) walk(root)

const leftover = {}
let changedFiles = 0

for (const file of files) {
  const source = fs.readFileSync(file, 'utf8')
  if (!CJK.test(source) && !EMOJI_RE.test(source)) continue
  EMOJI_RE.lastIndex = 0
  const lines = source.split('\n')
  let touched = false
  let i = 0
  while (i < lines.length) {
    if (!CALL_RE.test(lines[i])) {
      i++
      continue
    }
    let end = i
    let depth = 0
    let started = false
    const count = (s) => {
      for (const ch of stripLiterals(s)) {
        if (ch === '(') {
          depth++
          started = true
        } else if (ch === ')') depth--
      }
    }
    count(lines[end])
    while (started && depth > 0 && end + 1 < lines.length && end - i < 12) {
      end++
      count(lines[end])
    }
    const chunk = lines.slice(i, end + 1).join('\n')
    if (!CJK.test(chunk) && !EMOJI_RE.test(chunk)) {
      EMOJI_RE.lastIndex = 0
      i = end + 1
      continue
    }
    EMOJI_RE.lastIndex = 0
    const replaced = chunk.replace(LITERAL_RE, (match, single, double, template) => {
      const value = single ?? double ?? template
      if (!value) return match
      if (!CJK.test(value) && !EMOJI_RE.test(value)) {
        EMOJI_RE.lastIndex = 0
        return match
      }
      EMOJI_RE.lastIndex = 0
      const quote = single !== undefined ? "'" : double !== undefined ? '"' : '`'
      const next = translate(value)
      return next === value ? match : quote + next + quote
    })
    if (replaced !== chunk) {
      touched = true
      const key = file.replace(/\\/g, '/')
      if (CJK.test(replaced)) {
        if (!leftover[key]) leftover[key] = []
        for (const line of replaced.split('\n')) {
          if (CJK.test(line)) leftover[key].push(line.trim())
        }
      }
      const nextLines = replaced.split('\n')
      lines.splice(i, end + 1, ...nextLines)
      i += nextLines.length
      continue
    }
    i = end + 1
  }
  if (touched) {
    fs.writeFileSync(file, lines.join('\n'), 'utf8')
    changedFiles++
  }
}

fs.writeFileSync('tmp-leftover.json', JSON.stringify(leftover, null, 1), 'utf8')
console.log('changed files:', changedFiles)
console.log('files with leftover CJK:', Object.keys(leftover).length)
