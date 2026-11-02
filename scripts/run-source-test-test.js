const path = require('path')
const fs = require('fs')
const Module = require('module')
const babel = require('@babel/core')

const projectRoot = path.resolve(__dirname, '..')

const transformTs = (src, filename) => {
  return babel.transformSync(src, {
    filename,
    presets: [['@react-native/babel-preset', {}]],
    plugins: [
      [
        require.resolve('babel-plugin-module-resolver'),
        {
          alias: { '@': path.join(projectRoot, 'src') },
          extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
        },
      ],
    ],
    babelrc: false,
    configFile: false,
  }).code
}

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
