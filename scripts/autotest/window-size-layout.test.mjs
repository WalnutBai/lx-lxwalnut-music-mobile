import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function load(source, bindings = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  runInNewContext(outputText, { module, exports: module.exports, ...bindings })
  return module.exports
}

test('layout hook switches from full screen to the current split-screen dimensions', () => {
  let dimensions = { width: 900, height: 450, scale: 1 }
  let memo
  let keys
  const hook = load(readFileSync(new URL('../../src/utils/hooks/useWindowSize.ts', import.meta.url), 'utf8'), {
    require: (name) => {
      if (name === 'react-native') return { useWindowDimensions: () => dimensions }
      assert.equal(name, 'react')
      return { useMemo: (create, nextKeys) => {
        if (!keys || nextKeys.some((value, i) => keys[i] !== value)) {
          memo = create()
          keys = nextKeys
        }
        return memo
      } }
    },
  }).default
  const fullScreen = hook()
  dimensions = { width: 360, height: 450, scale: 1 }
  assert.equal(fullScreen.width, 900)
  const splitScreen = hook()
  assert.notEqual(splitScreen, fullScreen)
  assert.equal(splitScreen.width, 360)
  assert.equal(splitScreen.height, 450)
  assert.equal(hook(), splitScreen)
})

test('row info uses current window, preserving the medium and single list rules', () => {
  const src = readFileSync(new URL('../../src/utils/tools.ts', import.meta.url), 'utf8')
  const rowInfo = src.slice(src.indexOf('export const isHorizontalMode'), src.indexOf('export const toMD5'))
  let window = { width: 980, height: 460 }
  const api = load(rowInfo, { Dimensions: { get: (name) => {
    assert.equal(name, 'window')
    return window
  } } })
  assert.equal(api.getRowInfo('full').rowNum, 2)
  assert.equal(api.getRowInfo('medium').rowWidth, '50%')
  assert.equal(api.getRowInfo('single').rowWidth, '100%')
  window = { width: 720, height: 460 }
  assert.equal(api.getRowInfo('full').rowNum, 2)
  assert.equal(api.getRowInfo('medium').rowNum, undefined)
  window = { width: 350, height: 460 }
  assert.equal(api.getRowInfo('full').rowWidth, '100%')
})
