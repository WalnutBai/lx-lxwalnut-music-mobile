import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = readFileSync(new URL('../../src/screens/Home/Vertical/playlistDirectoryRefresh.ts', import.meta.url), 'utf8')
const code = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 })
const tick = () => new Promise(resolve => setImmediate(resolve))

const fixture = (initiallyVisible = true) => {
  const exports = {}
  const timers = new Map()
  const requests = []
  let timerId = 0
  runInNewContext(code, {
    exports,
    setTimeout(fn) {
      timers.set(++timerId, fn)
      return timerId
    },
    clearTimeout: id => timers.delete(id),
  })
  const directory = exports.createPlaylistDirectoryRefresh(initiallyVisible, () =>
    new Promise(resolve => requests.push(resolve))
  )
  return {
    directory, requests,
    async flush() {
      const callbacks = [...timers.values()]
      timers.clear()
      callbacks.forEach(fn => fn())
      await tick()
    },
  }
}

test('player return does not reload the directory without a successful playlist write', async () => {
  const { directory, requests, flush } = fixture()
  directory.setVisible(false)
  directory.setVisible(true)
  await flush()
  assert.equal(requests.length, 0)
})

test('multiple successful writes from the player reload the directory once on return', async () => {
  const { directory, requests, flush } = fixture()
  directory.setVisible(false)
  directory.markChanged()
  directory.markChanged()
  await flush()
  assert.equal(requests.length, 0)
  directory.setVisible(true)
  await flush()
  assert.equal(requests.length, 1)
  requests[0]()
  await tick()
  await flush()
  assert.equal(requests.length, 1)
})

test('late red-heart success after return still reloads and a write during the load is not lost', async () => {
  const { directory, requests, flush } = fixture()
  directory.setVisible(false)
  directory.setVisible(true)
  directory.markChanged()
  await flush()
  assert.equal(requests.length, 1)
  directory.markChanged()
  directory.markChanged()
  await flush()
  assert.equal(requests.length, 1)
  requests[0]()
  await tick()
  await flush()
  assert.equal(requests.length, 2)
})

test('switching away or disposing the Mine page cancels a queued directory refresh', async () => {
  const { directory, requests, flush } = fixture()
  directory.markChanged()
  directory.setVisible(false)
  await flush()
  assert.equal(requests.length, 0)
  directory.setVisible(true)
  directory.dispose()
  directory.markChanged()
  directory.setVisible(true)
  await flush()
  assert.equal(requests.length, 0)
})

const eventPath = new URL('../../src/event/Event.ts', import.meta.url)
const eventExports = {}
runInNewContext(ts.transpile(readFileSync(eventPath, 'utf8'), {
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2020,
}), { exports: eventExports, setImmediate })
const Event = eventExports.default

const minePath = new URL('../../src/screens/Home/Vertical/MyPage.tsx', import.meta.url)
const mineAst = ts.createSourceFile('MyPage.tsx', readFileSync(minePath, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const findDirectoryEffect = node => {
  if (ts.isCallExpression(node) && node.expression.getText(mineAst) === 'useEffect' &&
      node.arguments[0].getText(mineAst).includes('createPlaylistDirectoryRefresh')) {
    return node.arguments[0].getText(mineAst)
  }
  return ts.forEachChild(node, findDirectoryEffect)
}

for (const late of [false, true]) {
  test('cold Mine mount before Home registers: refreshes on ' + (late ? 'late write confirmation' : 'player return'), async () => {
    const { directory, requests, flush } = fixture(false)
    const account = { cookie: 'test', version: 1 }
    const commonState = { componentIds: [] }
    const stateEvent = new Event()
    const appEvent = new Event()
    let didAppear
    const dispose = runInNewContext(ts.transpile('(' + findDirectoryEffect(mineAst) + ')()', {
      target: ts.ScriptTarget.ES2020,
    }), {
      mineActive: true,
      source: 'tx',
      COMPONENT_IDS: { home: 'home' },
      commonState,
      capturePlaylistAccount: () => account,
      isCurrentPlaylistAccount: candidate => candidate === account,
      createPlaylistDirectoryRefresh(visible) {
        directory.setVisible(visible)
        return directory
      },
      Navigation: { events: () => ({
        registerComponentDidAppearListener(fn) {
          didAppear = fn
          return { remove() { didAppear = undefined } }
        },
      }) },
      global: { state_event: stateEvent, app_event: appEvent },
    })
    commonState.componentIds = [{ name: 'home', id: 'home-id' }]
    stateEvent.emit('componentIdsUpdated', [...commonState.componentIds])
    await tick()
    assert.equal(appEvent.listeners.get('playlist_tracks_committed')?.length, 1)
    didAppear({ componentId: 'player-id' })
    if (!late) appEvent.emitSync('playlist_tracks_committed', 'tx', 1)
    await flush()
    assert.equal(requests.length, 0)
    didAppear({ componentId: 'home-id' })
    if (late) appEvent.emitSync('playlist_tracks_committed', 'tx', 1)
    await flush()
    assert.equal(requests.length, 1)
    requests[0]()
    dispose()
    assert.equal(stateEvent.listeners.get('componentIdsUpdated')?.length, 0)
    assert.equal(appEvent.listeners.get('playlist_tracks_committed')?.length, 0)
    assert.equal(didAppear, undefined)
  })
}
