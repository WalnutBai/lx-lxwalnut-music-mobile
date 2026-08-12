/**
 * 分配层（classify.ts）轻量单元测试 runner
 * 无 jest 依赖：用项目自带 babel 将 TS 转译为 CommonJS 后直接跑断言。
 *
 * 运行：node scripts/run-source-test-test.js
 */
const path = require('path')
const fs = require('fs')
const Module = require('module')
const babel = require('@babel/core')

const projectRoot = path.resolve(__dirname, '..')

const transformTs = (src, filename) => {
  return babel.transformSync(src, {
    filename,
    presets: [['@react-native/babel-preset', {}]],
    plugins: [[require.resolve('babel-plugin-module-resolver'), {
      alias: { '@': path.join(projectRoot, 'src') },
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
    }]],
    babelrc: false,
    configFile: false,
  }).code
}

// 注册 .ts 加载钩子，node 解析无扩展名路径时会自动尝试 .ts
Module._extensions['.ts'] = (module, filename) => {
  const src = fs.readFileSync(filename, 'utf8')
  module._compile(transformTs(src, filename), filename)
}

const testFile = path.join(projectRoot, 'src/utils/sourceTest/__tests__/classify.test.ts')
require(testFile)

const result = global.__testResult
if (result && result.failed === 0) {
  console.log('ALL PASS ✓')
  process.exit(0)
} else {
  console.log(`HAS FAILURES ✗ (失败 ${result ? result.failed : 'unknown'} 个)`)
  process.exit(1)
}
