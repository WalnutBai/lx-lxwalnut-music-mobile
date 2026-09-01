const fs = require('fs')
const path = require('path')
const Module = require('module')
const babel = require('@babel/core')

const projectRoot = path.resolve(__dirname, '..')
const srcRoot = path.join(projectRoot, 'src')
const target = path.join(projectRoot, 'src/utils/musicSdk/wy/leaderboard.js')
const originalLoad = Module._load
const originalJsExtension = Module._extensions['.js']

let getListArgs = null
const trackIds = [{ id: 1 }, { id: 2 }]
const stubs = new Map([
  ['/src/utils/musicSdk/wy/utils/crypto', { weapi: (value) => value }],
  [
    '/src/utils/request',
    {
      httpFetch: () => ({
        promise: Promise.resolve({
          statusCode: 200,
          body: { code: 200, playlist: { trackIds } },
        }),
      }),
    },
  ],
  [
    '/src/utils/musicSdk/wy/musicDetail',
    {
      __esModule: true,
      default: {
        getList: async (...args) => {
          getListArgs = args
          return { source: 'wy', list: [{ id: 1 }, { id: 2 }] }
        },
      },
    },
  ],
])

Module._load = function (request, parent, isMain) {
  if (request === './utils/crypto') return stubs.get('/src/utils/musicSdk/wy/utils/crypto')
  if (request === '../../request') return stubs.get('/src/utils/request')
  if (request === './musicDetail') return stubs.get('/src/utils/musicSdk/wy/musicDetail')
  const normalized = request.replace(/\\/g, '/')
  for (const [suffix, value] of stubs) {
    if (normalized.endsWith(suffix) || normalized.endsWith(`${suffix}.js`)) return value
  }
  return originalLoad.call(this, request, parent, isMain)
}

Module._extensions['.js'] = (module, filename) => {
  if (!filename.startsWith(path.join(projectRoot, 'src')))
    return originalJsExtension(module, filename)
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    presets: [['@react-native/babel-preset', {}]],
    plugins: [
      [
        require.resolve('babel-plugin-module-resolver'),
        { alias: { '@': srcRoot }, extensions: ['.js', '.ts', '.tsx'] },
      ],
    ],
    babelrc: false,
    configFile: false,
  }).code
  module._compile(code, filename)
}

;(async () => {
  const leaderboard = require(target).default
  const result = await leaderboard.getList('board', 1)
  if (getListArgs?.[2] !== true) throw new Error('排行榜未强制请求完整音质')
  if (getListArgs?.[0]?.join(',') !== '1,2') throw new Error('排行榜歌曲 ID 传递异常')
  if (result.list.length !== 2) throw new Error('排行榜结果数量异常')
  console.log('leaderboard quality: forceQualityDetail passed')
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
