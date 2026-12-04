import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const {
  buildFoliaLines, createFoliaClock, FOLIA_MODES, createFoliaRandomPicker, normalizeFoliaRandomModes,
  isFoliaExternalPage, readFoliaBackground, isFoliaFirstFrame, resolveFoliaSampledTone,
  readFoliaEdgeTones, resolveFoliaEdgeTones,
} = require('../../.tmp/autotest/src/screens/PlayDetail/folia/playback.js')
const { createFoliaTypographyBackup, normalizeFoliaTypographyBackup } =
  require('../../.tmp/autotest/src/screens/PlayDetail/folia/typography.js')

test('Folia backups preserve portable font and subtitle settings without copying device-only choices', () => {
  const backup = createFoliaTypographyBackup({
    font: 'serif', scale: 1.35, layout: 'translation+romanization|only', subtitleBackground: true,
    spectrum: true, uploadedFont: true, subtitleUploadedFont: true,
  })
  assert.equal(backup.version, 1)
  assert.equal(backup.text.font, 'serif')
  assert.equal(backup.text.scale, 1.35)
  assert.equal(backup.text.layout, 'translation+romanization|only')
  assert.equal(backup.text.subtitleBackground, true)
  for (const key of ['uploadedFont', 'subtitleUploadedFont', 'spectrum']) {
    assert.equal(Object.hasOwn(backup.text, key), false)
  }
  assert.deepEqual(normalizeFoliaTypographyBackup(JSON.parse(JSON.stringify(backup))), backup)
})

test('Folia backup validation rejects unknown versions and sanitizes malformed typography', () => {
  assert.equal(normalizeFoliaTypographyBackup(null), null)
  assert.equal(normalizeFoliaTypographyBackup({ version: 2, text: {} }), null)
  assert.equal(normalizeFoliaTypographyBackup({ version: 1, text: [] }), null)
  assert.deepEqual(normalizeFoliaTypographyBackup({
    version: 1,
    text: { font: 'bad', scale: 500, layout: 'next+current', subtitleBackground: 1, inject: true },
  }), createFoliaTypographyBackup({}))
})

test('Folia settings restore independent subtitles, safe font stacks, MV quality and motion preferences', () => {
  const backup = createFoliaTypographyBackup({
    subtitleContent: 'both', hideBottomSubtitle: true, mvResolution: 720,
    followSystemMotion: true, animateStyleSwitch: true, staticRendering: true, flatLyrics: true,
    fontFallbacks: [' Noto Serif CJK SC ', 'Noto Serif CJK SC', 'invalid;css', '思源宋体', 'unused'],
    subtitleFontFallbacks: ['Roboto'],
    wordColors: [{ word: '雨爱', color: '#FF88CC' }, { word: 'bad', color: 'url(bad)' }],
  })
  assert.deepEqual(backup.text.fontFallbacks, ['Noto Serif CJK SC', '思源宋体'])
  assert.deepEqual(backup.text.subtitleFontFallbacks, ['Roboto'])
  assert.deepEqual(backup.text.wordColors, [{ word: '雨爱', color: '#ff88cc' }])
  assert.equal(backup.text.subtitleContent, 'both')
  assert.equal(backup.text.hideBottomSubtitle, true)
  assert.equal(backup.text.mvResolution, 720)
  for (const key of ['followSystemMotion', 'animateStyleSwitch', 'staticRendering', 'flatLyrics']) {
    assert.equal(backup.text[key], true)
  }
  assert.deepEqual(normalizeFoliaTypographyBackup(JSON.parse(JSON.stringify(backup))), backup)
  assert.equal(createFoliaTypographyBackup({ mvResolution: 2160 }).text.mvResolution, 480)
})

test('Folia offers all 19 effects and no blank or still option, with localized names', () => {
  const expected = [
    'cadenza', 'cappella', 'claddagh', 'classic', 'diorama', 'fume', 'hanabi', 'kinetic',
    'lumiere', 'machi', 'metaphor', 'monet', 'nebbia', 'partita', 'pendolo', 'prompt',
    'sonnet', 'tempera', 'tilt',
  ]
  assert.deepEqual([...FOLIA_MODES].sort(), expected)
  for (const locale of ['zh-cn', 'zh-tw']) {
    const strings = JSON.parse(readFileSync(new URL(`../../src/lang/${locale}.json`, import.meta.url), 'utf8'))
    for (const mode of ['native', ...expected]) {
      const label = strings[`play_detail_setting_folia_${mode}`]
      assert.ok(typeof label === 'string' && label.trim(), `${locale}: ${mode}`)
    }
  }
})

test('the random pool is limited to offered effects and defaults to all of them', () => {
  assert.deepEqual(normalizeFoliaRandomModes(), FOLIA_MODES)
  assert.deepEqual(normalizeFoliaRandomModes(['blank', 'still', 'native']), FOLIA_MODES)
  assert.deepEqual(normalizeFoliaRandomModes(['kinetic', 'hanabi', 'hanabi', 'unknown']), ['hanabi', 'kinetic'])
})

test('random mode holds for one song and changes to another candidate on a track change', () => {
  const pick = createFoliaRandomPicker(() => 0)
  const modes = ['monet', 'hanabi', 'kinetic']
  assert.equal(pick('song-a', false, 'monet', modes), null)
  assert.equal(pick('song-a', true, 'monet', modes), null)
  assert.equal(pick('song-b', true, 'monet', modes), 'hanabi')
  assert.equal(pick('song-b', true, 'hanabi', modes), null)
  assert.equal(pick(null, true, 'hanabi', modes), null)
  assert.equal(pick('song-b', true, 'hanabi', modes), null)
  assert.equal(pick('song-a', true, 'hanabi', modes), 'monet')
})

test('editing candidates only redraws when the live style leaves the pool', () => {
  const pick = createFoliaRandomPicker(() => 0.99)
  assert.equal(pick('song-a', true, 'native', ['monet', 'hanabi']), 'hanabi')
  assert.equal(pick('song-a', true, 'hanabi', ['hanabi', 'kinetic']), null)
  assert.equal(pick('song-a', true, 'hanabi', ['kinetic']), 'kinetic')
  assert.equal(pick('song-b', true, 'kinetic', ['kinetic']), null)
  assert.equal(pick('song-c', false, 'monet', ['kinetic']), null)
  assert.equal(pick('song-c', true, 'monet', ['kinetic']), 'kinetic')
})

test('Folia accepts a painted frame only for the current song revision', () => {
  assert.equal(isFoliaFirstFrame({ type: 'ready' }, 3), false)
  assert.equal(isFoliaFirstFrame({ type: 'background', revision: 3, color: '#594e68' }, 3), false)
  assert.equal(isFoliaFirstFrame({ type: 'first-frame', revision: 2 }, 3), false)
  assert.equal(isFoliaFirstFrame({ type: 'first-frame', revision: 0 }, 0), false)
  assert.equal(isFoliaFirstFrame({ type: 'first-frame', revision: 3 }, 3), true)
})

test('only the current Folia frame can supply an opaque background color', () => {
  const message = { type: 'background', revision: 3, color: '#594e68' }
  assert.equal(readFoliaBackground(message, 3), '#594e68')
  assert.equal(readFoliaBackground(message, 4), null)
  assert.equal(readFoliaBackground({ ...message, color: 'transparent' }, 3), null)
  assert.equal(readFoliaBackground({ ...message, color: '#594e68\n' }, 3), null)
  assert.equal(readFoliaBackground({ ...message, type: 'ready' }, 3), null)
  assert.equal(readFoliaBackground(null, 3), null)
})

test('the embedded background accepts HTTPS pages without entering the Folia bridge origin', () => {
  assert.equal(isFoliaExternalPage('https://example.com:8443/path?a=1'), true)
  for (const url of ['http://example.com', 'file:///tmp/index.html', 'https://folia.lx.invalid/index.html',
    'https://FOLIA.LX.INVALID.:443/index.html', 'https://example.com@folia.lx.invalid/', 'https://example.com\\@other.com']) {
    assert.equal(isFoliaExternalPage(url), false, url)
  }
})

test('Folia background sampling skips empty pixels and keeps controls readable', () => {
  assert.equal(resolveFoliaSampledTone([240, 10, 30, 0], false), null)
  assert.equal(resolveFoliaSampledTone([0, 40, 80, 255, 255, 0, 0, 0], false), '#002850')
  assert.equal(resolveFoliaSampledTone([255, 255, 255, 255], false), '#686868')
  assert.equal(resolveFoliaSampledTone([0, 0, 0, 255], true), '#aeaeae')
})

test('Folia background sampling follows changes without jumping to the next frame color', () => {
  const settled = resolveFoliaSampledTone([0, 40, 80, 255], false)
  const nextPixels = [80, 10, 5, 255]
  const next = resolveFoliaSampledTone(nextPixels, false, settled)
  assert.equal(next, '#1c1e36')
  assert.notEqual(next, resolveFoliaSampledTone(nextPixels, false))
})

test('Folia landscape samples three vertical bands and fills missing samples', () => {
  const fallback = '#16131e'
  const pixels = Uint8ClampedArray.of(30, 0, 0, 255, 0, 40, 0, 255, 0, 0, 50, 255)
  const tones = resolveFoliaEdgeTones(pixels, false, fallback)
  assert.deepEqual(tones, ['#1e0000', '#002800', '#000032'])
  assert.equal(resolveFoliaEdgeTones(pixels, false, fallback, tones), tones)
  pixels[7] = 0
  assert.deepEqual(resolveFoliaEdgeTones(pixels, false, fallback), ['#1e0000', fallback, '#000032'])
  assert.equal(resolveFoliaEdgeTones(pixels, false, fallback, tones), tones)
  assert.equal(resolveFoliaEdgeTones(new Uint8ClampedArray(12), false, fallback), null)
})

test('Folia landscape accepts exactly three opaque edge colors', () => {
  const tones = ['#1e0000', '#002800', '#000032']
  assert.deepEqual(readFoliaEdgeTones(tones), tones)
  for (const value of [null, tones.slice(1), [...tones, '#fff'], [...tones.slice(0, 2), 'transparent']]) {
    assert.equal(readFoliaEdgeTones(value), null)
  }
})

test('maps word offsets and distinctly labeled alternate lyrics to playback seconds', () => {
  const first = { time: 2000, text: 'Hello world', extendedLyrics: [] }
  const last = { time: 5000, text: 'End', extendedLyrics: ['duplicate timestamp'] }
  const lines = buildFoliaLines({
    lines: [first, last],
    translations: [first, { ...last, extendedLyrics: [...last.extendedLyrics, '结束'] }],
    romanizations: [{ ...first, extendedLyrics: ['he lo'] }, last],
    adjustment: 0,
    duration: 8,
    wordLines: [{ time: 2000, words: [
      { text: 'Hello ', startTime: 0, time: 500 },
      { text: 'world', startTime: 600, time: 1000 },
    ] }],
  })

  assert.deepEqual(lines.map(({ startTime, endTime, translation, romanization }) => (
    [startTime, endTime, translation, romanization]
  )), [[2, 3.6, undefined, 'he lo'], [5, 8, '结束', undefined]])
  assert.deepEqual(lines[0].words, [
    { text: 'Hello ', startTime: 2, endTime: 2.5 },
    { text: 'world', startTime: 2.6, endTime: 3.6 },
  ])
  assert.deepEqual(lines[1].words, [{ text: 'End', startTime: 5, endTime: 8 }])
})

test('applies the LRC offset and LX timing adjustment once', () => {
  const [line] = buildFoliaLines({
    lines: [{ time: 2000, text: 'End', extendedLyrics: [] }],
    adjustment: 150,
    duration: 3,
  })
  assert.equal(line.startTime, 1.85)
  assert.equal(line.endTime, 3)
})

test('clock rejects late messages across seek, lyric revisions, and song switches', () => {
  const clock = createFoliaClock()
  assert.equal(clock.accept({ revision: 1, sequence: 1, position: 10, rate: 1.5, playing: true }, 1000), true)
  assert.equal(clock.at(2000), 11.5)
  assert.equal(clock.accept({ revision: 1, sequence: 3, position: 4, rate: 1, playing: false }, 2100), true)
  assert.equal(clock.accept({ revision: 1, sequence: 2, position: 11.5, rate: 1.5, playing: true }, 2200), false)
  assert.equal(clock.at(4000), 4)
  assert.equal(clock.accept({ revision: 3, sequence: 4, position: 0, rate: 2, playing: true }, 5000), true)
  assert.equal(clock.accept({ revision: 2, sequence: 5, position: 15, rate: 1, playing: true }, 5200), false)
  assert.equal(clock.at(6000), 2)
})

test('the lyric clock holds while hidden and resumes from the player position', () => {
  const clock = createFoliaClock()
  const anchor = { revision: 1, sequence: 1, position: 10, rate: 1.5, playing: true }
  assert.equal(clock.accept(anchor, 1000), true)
  assert.equal(clock.at(2000), 11.5)
  assert.equal(clock.accept({ ...anchor, sequence: 2, position: 11.5, foreground: false }, 2000), true)
  assert.equal(clock.at(5000), 11.5)
  assert.equal(clock.accept({ ...anchor, sequence: 3, position: 16, foreground: true }, 5000), true)
  assert.equal(clock.at(6000), 17.5)
})
