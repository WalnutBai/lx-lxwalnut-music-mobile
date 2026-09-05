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
        { alias: { '@': srcRoot }, extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'] },
      ],
    ],
    babelrc: false,
    configFile: false,
  }).code
  module._compile(code, filename)
}

try {
  const {
    LOCAL_BACKUP_FILES,
    createThemesBackup,
    createImagesBackup,
    createOtherBackupData,
    parseLocalZipBackup,
    mergeLocalBackupData,
  } = require(path.join(projectRoot, 'src/core/sync/localBackupFormat.ts'))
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
    selection,
    lists: { defaultList: [], loveList: [], userList: [], tempList: [] },
    playStats: [{ id: 'stats-1' }],
    downloadTasks: [{ id: 'task-1' }],
    settings: { 'theme.id': 'green' },
    cookies: { 'common.wy_cookie': 'cookie' },
    webAccounts: { webdav: { url: 'https://example.test' } },
    themesData: [{ id: 'theme-1', name: 'Theme' }],
    privateStorageRoot: '/data',
    privateFiles: [
      { path: 'fonts/custom.ttf', data: 'AAECAw==' },
      { path: 'theme_images/theme.png', data: 'BAUG' },
      { path: 'backgrounds/bg.jpg', data: 'BwgJ' },
    ],
  }

  const themes = createThemesBackup(data, 123)
  const images = createImagesBackup(data, 123)
  const other = createOtherBackupData(data, selection)
  const names = Object.values(LOCAL_BACKUP_FILES).sort()
  const expected = ['images.zip', 'lx_backup.lxmc', 'themes.zip']
  if (JSON.stringify(names) !== JSON.stringify(expected))
    throw new Error(`unexpected names: ${names}`)
  if (other.data.privateFiles || other.data.themesData)
    throw new Error('LXMC must not contain theme assets')
  if (other.data.selection?.themes || other.data.selection?.images) {
    throw new Error('LXMC selection must exclude themes and images')
  }

  const themePart = parseLocalZipBackup(themes)
  const imagePart = parseLocalZipBackup(images)
  if (themePart.data.privateFiles?.[0]?.path !== 'fonts/custom.ttf') {
    throw new Error('themes.zip missing font')
  }
  if (imagePart.data.privateFiles?.length !== 2) throw new Error('images.zip missing images')

  const merged = mergeLocalBackupData(
    mergeLocalBackupData(other.data, themePart.data),
    imagePart.data
  )
  if (!merged.selection?.themes || !merged.selection?.images)
    throw new Error('merged selection is incomplete')
  if (merged.privateFiles?.length !== 3) throw new Error('merged private files are incomplete')
  if (merged.themesData?.[0]?.id !== 'theme-1') throw new Error('merged theme metadata is missing')
  console.log('PASS: local backup creates and restores themes.zip, images.zip and lx_backup.lxmc')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  Module._extensions['.ts'] = originalTs
}
