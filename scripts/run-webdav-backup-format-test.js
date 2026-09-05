const path = require('path')
const fs = require('fs')
const Module = require('module')
const babel = require('@babel/core')

const projectRoot = path.resolve(__dirname, '..')
const srcRoot = path.join(projectRoot, 'src')
const originalLoad = Module._load
const originalTs = Module._extensions['.ts']

const transform = (source, filename) =>
  babel.transformSync(source, {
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

Module._extensions['.ts'] = (module, filename) => {
  module._compile(transform(fs.readFileSync(filename, 'utf8'), filename), filename)
}

;(async () => {
  const { createWebDAVBackupFiles, parseWebDAVJsonFile, parseWebDAVZipFile } = require(
    path.join(projectRoot, 'src/core/sync/webdavBackupFormat.ts')
  )
  const selection = {
    lists: true,
    playStats: true,
    downloadTasks: true,
    settings: true,
    themes: true,
    images: true,
    cookies: true,
    webAccounts: true,
  }
  const data = {
    lists: { defaultList: [], loveList: [], userList: [], tempList: [] },
    playStats: [{ id: 'stats-1' }],
    playHistory: [{ id: 'history-1' }],
    downloadTasks: [{ id: 'download-1' }],
    settings: { 'theme.id': 'green' },
    userApis: { list: [{ id: 'user_api_1' }], scripts: { user_api_1: 'script' } },
    cookies: { 'common.wy_cookie': 'cookie' },
    webAccounts: { webdav: { url: 'https://example.test/dav' } },
    themesData: [{ id: 'theme-1', name: 'Theme' }],
    privateStorageRoot: '/data',
    privateFiles: [
      { path: 'fonts/custom.ttf', data: 'AAECAw==' },
      { path: 'theme_images/theme.png', data: 'BAUG' },
      { path: 'backgrounds/bg.jpg', data: 'BwgJ' },
    ],
  }
  const files = createWebDAVBackupFiles(data, selection, 123)
  if (files.length !== 8) throw new Error(`expected 8 files, got ${files.length}`)
  const names = files.map((file) => file.name).sort()
  const expected = [
    'accounts.json',
    'download-tasks.json',
    'images.zip',
    'play-stats.json',
    'playlists.json',
    'settings.json',
    'themes.zip',
    'user_apis.json',
  ]
  if (JSON.stringify(names) !== JSON.stringify(expected))
    throw new Error(`unexpected names: ${names}`)
  const listsFile = files.find((file) => file.name === 'playlists.json')
  const settingsFile = files.find((file) => file.name === 'settings.json')
  const userApisFile = files.find((file) => file.name === 'user_apis.json')
  const themesFile = files.find((file) => file.name === 'themes.zip')
  const imagesFile = files.find((file) => file.name === 'images.zip')
  if (!listsFile || typeof listsFile.content !== 'string') throw new Error('lists JSON missing')
  if (!themesFile || !(themesFile.content instanceof Uint8Array))
    throw new Error('themes ZIP missing')
  if (!imagesFile || !(imagesFile.content instanceof Uint8Array))
    throw new Error('images ZIP missing')
  if (!settingsFile || typeof settingsFile.content !== 'string')
    throw new Error('settings JSON missing')
  if (!userApisFile || typeof userApisFile.content !== 'string')
    throw new Error('user APIs JSON missing')
  const listsEnvelope = JSON.parse(listsFile.content)
  const settingsEnvelope = JSON.parse(settingsFile.content)
  const userApisEnvelope = JSON.parse(userApisFile.content)
  if (listsEnvelope.version !== '2' || !listsEnvelope.data)
    throw new Error('legacy playlists payload broken')
  if (settingsEnvelope.version !== '2' || !settingsEnvelope.data)
    throw new Error('legacy settings payload broken')
  if (userApisEnvelope.version !== '2' || !userApisEnvelope.data)
    throw new Error('legacy user APIs payload broken')
  const jsonPart = parseWebDAVJsonFile('playlists.json', listsFile.content)
  if (!jsonPart.data.lists) throw new Error('lists JSON payload missing')
  const themesPart = parseWebDAVZipFile(
    'themes.zip',
    Buffer.from(themesFile.content).toString('base64')
  )
  const imagesPart = parseWebDAVZipFile(
    'images.zip',
    Buffer.from(imagesFile.content).toString('base64')
  )
  if (themesPart.data.themesData?.[0]?.id !== 'theme-1')
    throw new Error('themes JSON payload missing')
  if (themesPart.data.privateFiles?.[0]?.path !== 'fonts/custom.ttf')
    throw new Error('font missing from themes ZIP')
  if (imagesPart.data.privateFiles?.length !== 2)
    throw new Error('image files missing from images ZIP')
  console.log('PASS: WebDAV backup keeps legacy names/payloads and creates 8 restorable files')
})()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => {
    Module._extensions['.ts'] = originalTs
    Module._load = originalLoad
  })
