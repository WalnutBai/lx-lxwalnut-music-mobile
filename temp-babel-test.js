const path = require('path')
const babel = require('@babel/core')
const fs = require('fs')

const file = 'src/utils/sourceTest/classify.ts'
const src = fs.readFileSync(path.resolve(file), 'utf8')
const out = babel.transformSync(src, {
  filename: file,
  presets: [['@react-native/babel-preset', {}]],
  plugins: [['babel-plugin-module-resolver', { alias: { '@': path.resolve('src') } }]],
  babelrc: false,
  configFile: false,
})
const head = out.code.split('\n').slice(0, 12).join('\n')
console.log('=== 转译产物头部 ===')
console.log(head)
console.log('=== 是否有 export 残留(异常) ===', /export\s+/.test(out.code))
console.log('=== 是否含 require 调用 ===', /require\(/.test(out.code))
