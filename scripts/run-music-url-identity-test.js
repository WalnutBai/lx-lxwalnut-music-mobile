const path = require('path')
const fs = require('fs')
const Module = require('module')
const babel = require('@babel/core')

const projectRoot = path.resolve(__dirname, '..')

Module._extensions['.ts'] = (module, filename) => {
  const src = fs.readFileSync(filename, 'utf8')
  const code = babel.transformSync(src, {
    filename,
    presets: [['@react-native/babel-preset', {}]],
    babelrc: false,
    configFile: false,
  }).code
  module._compile(code, filename)
}

require(path.join(projectRoot, 'src/core/music/__tests__/urlIdentity.test.ts'))

const result = global.__musicUrlIdentityTestResult
process.exit(result?.failed === 0 ? 0 : 1)
