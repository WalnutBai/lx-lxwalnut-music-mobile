import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveSavedTrackIndex } from '../../.tmp/autotest/src/core/init/player/resumePolicy.js'

const list = ['second', 'first', 'third'].map((id) => ({ id }))

test('cold resume finds the saved song after the playlist is reordered', () => {
  assert.equal(resolveSavedTrackIndex(list, { musicId: 'first', index: 0 }), 1)
})

test('a deleted saved song does not start a different track at the old index', () => {
  assert.equal(resolveSavedTrackIndex(list, { musicId: 'deleted', index: 0 }), -1)
})

test('legacy records without a song ID still restore a valid index', () => {
  assert.equal(resolveSavedTrackIndex(list, { index: 2 }), 2)
  assert.equal(resolveSavedTrackIndex(list, { index: -1 }), -1)
  assert.equal(resolveSavedTrackIndex(list, { index: 3 }), -1)
})
