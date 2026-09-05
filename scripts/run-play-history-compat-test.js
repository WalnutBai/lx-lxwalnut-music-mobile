const path = require('path')
const fs = require('fs')
const Module = require('module')
const babel = require('@babel/core')

const projectRoot = path.resolve(__dirname, '..')
const srcRoot = path.join(projectRoot, 'src')
const originalTs = Module._extensions['.ts']

Module._extensions['.ts'] = (module, filename) => {
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    presets: [['@react-native/babel-preset', {}]],
    plugins: [
      [
        require.resolve('babel-plugin-module-resolver'),
        {
          alias: { '@': srcRoot },
          extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
        },
      ],
    ],
    babelrc: false,
    configFile: false,
  }).code
  module._compile(code, filename)
}

try {
  const { convertLegacyPlayHistory, restoreCompatiblePlayStats } = require(
    path.join(projectRoot, 'src/core/sync/playHistoryCompat.ts')
  )
  const valid = {
    id: 'history-1',
    musicInfo: {
      id: 'wy_1',
      source: 'wy',
      name: 'Song',
      singer: 'Singer',
      interval: '03:00',
      meta: { albumName: 'Album' },
    },
    playedAt: 1000,
    playTime: 30,
    maxTime: 180,
    listId: 'search',
    source: 'Search',
  }
  const malformed = [
    null,
    {},
    { musicInfo: null },
    { musicInfo: {} },
    {
      musicInfo: { id: 'bad', source: 'wy', name: 'Bad' },
      playedAt: 'not-a-number',
    },
  ]
  const converted = convertLegacyPlayHistory([valid, ...malformed])
  if (converted.length !== 1)
    throw new Error(`expected one safe conversion, got ${converted.length}`)
  if (converted[0].fingerprint !== 'song|singer|album')
    throw new Error('legacy fingerprint mismatch')
  if (converted[0].mode !== 'online') throw new Error('legacy mode mismatch')
  if (convertLegacyPlayHistory({}).length !== 0)
    throw new Error('non-array history must be ignored')
  if (restoreCompatiblePlayStats([{ broken: true }], malformed).length !== 0) {
    throw new Error('malformed current and legacy records must be ignored')
  }
  const fallback = restoreCompatiblePlayStats(undefined, [valid, ...malformed])
  if (fallback.length !== 1)
    throw new Error('missing current stats must safely fall back to legacy history')
  const explicitEmpty = restoreCompatiblePlayStats([], [valid])
  if (explicitEmpty.length !== 0)
    throw new Error('explicit empty current stats must not resurrect legacy history')
  console.log('PASS: original play history converts safely; malformed records never throw')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  Module._extensions['.ts'] = originalTs
}
