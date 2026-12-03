import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
  createAutoHideTimer,
  isTapGesture,
  IMMERSIVE_EXIT_HIDE_DELAY_MS,
} = require('../../.tmp/autotest/src/screens/PlayDetail/Vertical/components/immersiveAutoHide.js')
const {
  getPortraitLyricImmersive,
  setPortraitLyricImmersive,
  subscribePortraitLyricImmersive,
} = require('../../.tmp/autotest/src/screens/PlayDetail/immersiveState.js')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('exit button auto-hide delay is 3 seconds', () => {
  assert.equal(IMMERSIVE_EXIT_HIDE_DELAY_MS, 3000)
})

test('auto-hide timer fires once after the delay from the last poke', async () => {
  let hides = 0
  const timer = createAutoHideTimer(40, () => {
    hides += 1
  })
  timer.poke()
  await sleep(25)
  timer.poke()
  await sleep(25)
  assert.equal(hides, 0)
  await sleep(40)
  assert.equal(hides, 1)
  timer.clear()
})

test('auto-hide timer clear prevents the pending hide', async () => {
  let hides = 0
  const timer = createAutoHideTimer(20, () => {
    hides += 1
  })
  timer.poke()
  timer.clear()
  await sleep(50)
  assert.equal(hides, 0)
})

test('tap gesture accepts small, quick touches and rejects swipes and long presses', () => {
  const start = { x: 100, y: 200, time: 1000 }
  assert.equal(isTapGesture(start, { x: 105, y: 196, time: 1150 }), true)
  assert.equal(isTapGesture(start, { x: 160, y: 200, time: 1100 }), false)
  assert.equal(isTapGesture(start, { x: 100, y: 320, time: 1100 }), false)
  assert.equal(isTapGesture(start, { x: 101, y: 201, time: 1600 }), false)
})

test('portrait immersive store notifies subscribers only on change', () => {
  assert.equal(getPortraitLyricImmersive(), false)
  let calls = 0
  const unsubscribe = subscribePortraitLyricImmersive(() => {
    calls += 1
  })
  setPortraitLyricImmersive(true)
  assert.equal(getPortraitLyricImmersive(), true)
  assert.equal(calls, 1)
  setPortraitLyricImmersive(true)
  assert.equal(calls, 1)
  setPortraitLyricImmersive(false)
  assert.equal(getPortraitLyricImmersive(), false)
  assert.equal(calls, 2)
  unsubscribe()
  setPortraitLyricImmersive(true)
  assert.equal(calls, 2)
  setPortraitLyricImmersive(false)
})
