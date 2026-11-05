const fs = require('fs')
const path = require('path')

const ROOTS = ['src', 'scripts', 'publish']
const SKIP = [/node_modules/, /\.min\.js$/, /lang[\\/]/, /\.d\.ts$/, /tmp-extract-log-strings/]

const CALL_RE =
  /(console\.(?:log|warn|error|info|debug)|(?<![\w.$])log\.(?:info|warn|error)|(?<![\w$])(?:playerLog|preloadLog|searchLog|txLog|webDAVLog|audioFxLog|pluginLog|devLog|sourceTestLog|webPlayerLog|drawerLog|bootLog|logError|logLocateInfo|logLocateFail|logPlayback|emitXiaomiSeekTrace)\s*\()/

const CJK = /[\u4e00-\u9fff]/
const LITERAL_RE = /'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"|`([^`\\]*(?:\\.[^`\\]*)*)`/g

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

const result = {}
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8')
  const lines = text.split('\n')
  const hits = []
  for (let i = 0; i < lines.length; i++) {
    if (!CALL_RE.test(lines[i])) continue
    // capture the call plus following lines until parens balance
    let chunk = lines[i]
    let depth = 0
    let started = false
    const count = (s) => {
      for (const ch of s) {
        if (ch === '(') {
          depth++
          started = true
        } else if (ch === ')') depth--
      }
    }
    count(chunk.split('//')[0])
    let j = i
    while (started && depth > 0 && j + 1 < lines.length && j - i < 8) {
      j++
      chunk += '\n' + lines[j]
      count(lines[j])
    }
    if (!CJK.test(chunk)) continue
    let m
    LITERAL_RE.lastIndex = 0
    while ((m = LITERAL_RE.exec(chunk))) {
      const value = m[1] ?? m[2] ?? m[3]
      if (value && CJK.test(value)) hits.push(value)
    }
  }
  if (hits.length) result[file.replace(/\\/g, '/')] = hits
}

const all = new Map()
for (const list of Object.values(result)) {
  for (const item of list) all.set(item, (all.get(item) || 0) + 1)
}
fs.writeFileSync('tmp-log-strings.json', JSON.stringify({ byFile: result, unique: [...all.keys()] }, null, 1))
console.log('files:', Object.keys(result).length, 'unique:', all.size)
