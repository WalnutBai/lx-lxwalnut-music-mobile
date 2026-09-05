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

;(async () => {
  const { validateListBackup, restoreListBackupSafely } = require(
    path.join(projectRoot, 'src/core/sync/listBackupCompat.ts')
  )
  const song = {
    id: 'wy_1',
    source: 'wy',
    name: 'Song',
    singer: 'Singer',
    interval: '03:00',
    meta: { songId: 1 },
  }
  const valid = {
    defaultList: [song],
    loveList: [{ ...song, id: 'wy_2' }],
    userList: [
      { id: 'user_1', name: '列表一', locationUpdateTime: null, list: [{ ...song, id: 'wy_3' }] },
      { id: 'user_2', name: '空列表', locationUpdateTime: null, list: [] },
    ],
    tempList: [{ ...song, id: 'wy_4' }],
  }
  const result = validateListBackup(valid)
  if (JSON.stringify(result) !== JSON.stringify(valid))
    throw new Error('validation changed valid list data')

  const invalidCases = [
    null,
    {},
    { ...valid, defaultList: null },
    { ...valid, loveList: [{ broken: true }] },
    { ...valid, userList: [{ id: 'user_1', name: '坏列表', list: null }] },
    {
      ...valid,
      userList: [
        { id: 'same', name: 'A', list: [] },
        { id: 'same', name: 'B', list: [] },
      ],
    },
    { ...valid, userList: [{ id: 'default', name: '冲突', list: [] }] },
    { ...valid, tempList: 'broken' },
  ]
  for (const value of invalidCases) {
    let rejected = false
    try {
      validateListBackup(value)
    } catch (error) {
      rejected = error instanceof Error && error.message.includes('拒绝覆盖本地歌单')
    }
    if (!rejected) throw new Error(`invalid list backup was accepted: ${JSON.stringify(value)}`)
  }
  const original = {
    defaultList: [{ ...song, id: 'original_1' }],
    loveList: [],
    userList: [],
    tempList: [],
  }
  const writes = []
  let attempt = 0
  let restored = false
  try {
    await restoreListBackupSafely(
      valid,
      async () => original,
      async (data) => {
        writes.push(data)
        attempt++
        if (attempt === 1) throw new Error('simulated write failure')
      }
    )
  } catch (error) {
    restored = error instanceof Error && error.message.includes('已自动恢复原有歌单')
  }
  if (!restored) throw new Error('failed overwrite did not report successful rollback')
  if (writes.length !== 2 || JSON.stringify(writes[1]) !== JSON.stringify(original)) {
    throw new Error('failed overwrite did not restore exact original snapshot')
  }
  console.log(
    'PASS: valid lists stay byte-equivalent; invalid backups never write; failed writes restore exact snapshot'
  )
})()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => {
    Module._extensions['.ts'] = originalTs
  })
