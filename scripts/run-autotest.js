const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const tscBin = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc')

if (!fs.existsSync(tscBin)) {
  console.error('[autotest] 找不到 typescript（node_modules/typescript），请先 npm install')
  process.exit(1)
}

console.log('[autotest] 1/2 编译纯逻辑模块 …')
execFileSync(process.execPath, [tscBin, '-p', 'scripts/autotest/tsconfig.json'], {
  stdio: 'inherit',
  cwd: root,
})

console.log('[autotest] 2/2 运行用例 …')
execFileSync(process.execPath, ['--test', 'scripts/autotest'], { stdio: 'inherit', cwd: root })
