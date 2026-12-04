import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
  createAutoHideTimer,
  isTapGesture,
  IMMERSIVE_EXIT_HIDE_DELAY_MS,
} = require('../../.tmp/autotest/src/screens/PlayDetail/Vertical/components/immersiveAutoHide.js')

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

test('exit button can rearm its hide timer after a long press', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  let hides = 0
  const timer = createAutoHideTimer(IMMERSIVE_EXIT_HIDE_DELAY_MS, () => {
    hides += 1
  })
  timer.poke()
  timer.clear()
  context.mock.timers.tick(IMMERSIVE_EXIT_HIDE_DELAY_MS + 100)
  assert.equal(hides, 0)
  timer.poke()
  context.mock.timers.tick(IMMERSIVE_EXIT_HIDE_DELAY_MS)
  assert.equal(hides, 1)
})
