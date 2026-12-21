import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync(
  new URL('../../src/components/common/DrawerLayoutFixed.tsx', import.meta.url),
  'utf8'
)
const animatedStyle = source.match(
  /const drawerAnimatedStyle = ([\s\S]*?)\s+const backdropAnimatedStyle/
)?.[1]
assert.ok(animatedStyle, 'drawer animated style not found')

const makeDrawer = (hiddenOffset) => {
  const offset = { value: hiddenOffset }
  const style = runInNewContext(animatedStyle, {
    useAnimatedStyle: (worklet) => worklet,
    offset,
    hiddenOffset,
  })
  return (x) => {
    offset.value = x
    const { opacity, transform } = style()
    assert.equal(transform[0].translateX, x)
    return opacity
  }
}

for (const [side, hiddenOffset] of [['left', -279], ['right', 279]]) {
  test(`${side}: hidden while closed, visible from the first drag through open and close`, () => {
    const opacity = makeDrawer(hiddenOffset)
    const firstFrame = hiddenOffset - Math.sign(hiddenOffset) * 0.25
    assert.equal(opacity(hiddenOffset), 0)
    assert.equal(opacity(firstFrame), 1)
    assert.equal(opacity(hiddenOffset / 2), 1)
    assert.equal(opacity(0), 1)
    assert.equal(opacity(firstFrame), 1)
    assert.equal(opacity(hiddenOffset), 0)
  })
}

test('a new window width uses its own closed position', () => {
  const opacity = makeDrawer(-186)
  assert.equal(opacity(-186), 0)
  assert.equal(opacity(-185.75), 1)
  assert.equal(opacity(0), 1)
})
