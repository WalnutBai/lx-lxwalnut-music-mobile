const fs = require('fs')
const path = require('path')

const target = path.resolve(
  __dirname,
  '..',
  'node_modules',
  'rn-fetch-blob',
  'react-native.config.js'
)
const invalidConfig = `module.exports = {
  dependency: {
    hooks: {
      prelink: 'node ./node_modules/rn-fetch-blob/scripts/prelink.js',
    },
  },
};
`
const validConfig = `module.exports = {};
`

if (!fs.existsSync(target)) {
  console.log('[rn-fetch-blob-patch] rn-fetch-blob 未安装，跳过。')
  process.exit(0)
}

const config = fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n')
if (config === validConfig) {
  console.log('[rn-fetch-blob-patch] 已应用过，跳过。')
  process.exit(0)
}
if (config !== invalidConfig) {
  console.warn('[rn-fetch-blob-patch] 配置内容与预期不符，未修改。')
  process.exitCode = 1
} else {
  fs.writeFileSync(target, validConfig, 'utf8')
  console.log('[rn-fetch-blob-patch] 已移除 RN 0.73 不支持的 dependency.hooks。')
}
