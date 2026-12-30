import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { parseMediaPlaylist } = require('../../.tmp/autotest/src/core/amPlaylist.js')

test('AM HLS 按顺序拼接初始化片段及所有音频片段', () => {
  const playlist = [
    '#EXTM3U',
    '#EXT-X-MAP:URI="init.mp4"',
    '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://prefetch"',
    '#EXTINF:2,',
    'first.m4s',
    '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://song"',
    '#EXTINF:2,',
    'second.m4s',
  ].join('\n')
  assert.deepEqual(parseMediaPlaylist(playlist, 'https://example.test/path/media.m3u8'), {
    segments: [
      { url: 'https://example.test/path/init.mp4' },
      { url: 'https://example.test/path/first.m4s' },
      { url: 'https://example.test/path/second.m4s' },
    ],
    prefetchKey: 'skd://prefetch',
    songKey: 'skd://song',
  })
})

test('AM HLS 字节范围保留每段偏移', () => {
  const playlist = [
    '#EXTM3U',
    '#EXT-X-MAP:URI="all.mp4",BYTERANGE="12@0"',
    '#EXT-X-BYTERANGE:5@12',
    'all.mp4',
    '#EXT-X-BYTERANGE:4',
    'all.mp4',
  ].join('\n')
  assert.deepEqual(parseMediaPlaylist(playlist, 'https://example.test/media.m3u8').segments, [
    { url: 'https://example.test/all.mp4', range: 'bytes=0-11' },
    { url: 'https://example.test/all.mp4', range: 'bytes=12-16' },
    { url: 'https://example.test/all.mp4', range: 'bytes=17-20' },
  ])
  assert.throws(() => parseMediaPlaylist('#EXT-X-BYTERANGE:abc\nall.mp4', 'https://example.test/media.m3u8'), /范围无效/)
})
