import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const compile = path => {
  const result = ts.transpileModule(read(path), {
    fileName: path, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  })
  assert.deepEqual(result.diagnostics, [])
  return result.outputText
}
const base = 'src/screens/Home/Views/Setting/settings/Sync/'
const dialogCode = compile(base + 'WebDAVConfigDialog.tsx')
const sharedDialogCode = compile('src/components/common/Dialog.tsx')
const modalCode = compile('src/components/common/Modal.tsx')
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const flush = () => new Promise(resolve => setImmediate(resolve))

// Render the actual TSX closures without a native runtime.
const fixtureHooks = () => {
  let index = 0
  const slots = []
  const cleanup = []
  const react = {
    forwardRef: fn => fn,
    memo: fn => fn,
    useCallback: fn => { index++; return fn },
    useRef: initial => {
      const i = index++
      if (!(i in slots)) slots[i] = { current: initial }
      return slots[i]
    },
    useState: initial => {
      const i = index++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }]
    },
    useEffect: fn => {
      const i = index++
      if (!(i in slots)) { slots[i] = true; cleanup.push(fn()) }
    },
    useMemo: fn => { index++; return fn() },
    useImperativeHandle: (ref, fn) => { index++; ref.current = fn() },
  }
  const jsx = (type, props) => ({ type, props })
  const modules = { react, 'react/jsx-runtime': { jsx, jsxs: jsx } }
  return {
    load: (code, mocks) => {
      const exports = {}
      new Function('require', 'exports', code)(key => {
        assert.ok(key in modules || key in mocks, key)
        const mod = modules[key] ?? mocks[key]
        return Object.hasOwn(mod, 'default') ? { __esModule: true, ...mod } : mod
      }, exports)
      return exports.default
    },
    render: (component, props, ref) => { index = 0; return component(props, ref) },
    unmount: () => cleanup.forEach(fn => fn?.()),
  }
}
const find = (node, predicate) => {
  if (Array.isArray(node)) return node.flatMap(child => find(child, predicate))
  if (!node || typeof node !== 'object') return []
  return [...(predicate(node) ? [node] : []), ...find(node.props?.children, predicate)]
}

const settingsKeys = ['url', 'username', 'password', 'path'].map(key => 'sync.webdav.' + key)
const old = Object.fromEntries(settingsKeys.map((key, i) => [key, ['https://old.invalid', 'old-user', 'old-password', '/old/'][i]]))
const next = Object.fromEntries(settingsKeys.map((key, i) => [key, ['https://new.invalid', 'new-user', 'new-password', '/new/'][i]]))

const fixture = () => {
  const hooks = fixtureHooks()
  const settings = { ...old }
  const tests = [], confirmations = [], commits = [], toasts = []
  const ref = {}
  let visible = false
  let root
  const configDialog = hooks.load(dialogCode, {
    'react-native': { Keyboard: { dismiss() {} }, ScrollView: 'ScrollView', View: 'View' },
    '@/components/common/Dialog': { default: 'Dialog' },
    '@/lang': { useI18n: () => key => key },
    '@/store/setting/state': { default: { setting: settings } },
    '@/core/common': { updateSetting: patch => { commits.push({ ...patch }); Object.assign(settings, patch) } },
    '@/utils/tools': {
      toast: msg => toasts.push(msg),
      confirmDialog: args => {
        const result = deferred()
        confirmations.push({ ...result, args })
        return result.promise
      },
    },
    '@/utils/webdav': {
      testConnection: (config, signal) => {
        const result = deferred()
        tests.push({ ...result, config, signal })
        return result.promise
      },
    },
    '../../prts/AkButton': { default: 'Button' },
    '../../prts/useAk': { useAk: () => ({ s: x => x }) },
    './AkField': { default: 'Field' },
  })
  const render = () => {
    root = hooks.render(configDialog, {}, ref)
    root.props.ref.current = { setVisible: value => { visible = value } }
    return root
  }
  const open = () => { ref.current.open(); render(); assert.equal(visible, true) }
  const fields = () => find(root, x => x.type === 'Field')
  const buttons = () => find(root, x => x.type === 'Button')
  const edit = patch => {
    settingsKeys.forEach((key, i) => {
      if (Object.hasOwn(patch, key)) { fields()[i].props.onChangeText(patch[key]); render() }
    })
  }
  const save = () => buttons()[1].props.onPress()
  const cancel = (source = 'footer') => source === 'footer' ? buttons()[0].props.onPress() : root.props.onRequestHide()
  render()
  return { render, open, fields, buttons, tests, confirmations, commits, toasts, edit, save, cancel, settings, visible: () => visible, unmount: hooks.unmount }
}

test('A01/A02/A03/A04/A06: edit all fields locally, test once, atomically save four fields only on success', async () => {
  const f = fixture()
  f.open()
  f.edit({ 'sync.webdav.url': next['sync.webdav.url'] })
  assert.equal(f.fields()[2].props.value, old['sync.webdav.password'], 'changing the server keeps the draft password')
  assert.deepEqual(f.settings, old)
  assert.equal(f.tests.length, 0)
  assert.ok(f.fields().every(node => !node.props.onCommit && !node.props.onSubmitEditing))
  f.edit(next)
  f.save(); f.save()
  f.render()
  assert.equal(f.tests.length, 1)
  assert.deepEqual(f.tests[0].config, { url: next[settingsKeys[0]], username: next[settingsKeys[1]], password: next[settingsKeys[2]], path: next[settingsKeys[3]] })
  assert.deepEqual(f.settings, old)
  assert.ok(f.fields().every(node => node.props.disabled))
  assert.equal(f.buttons()[1].props.disabled, true)
  assert.equal(f.buttons()[1].props.children, 'setting_sync_webdav_testing_save')
  f.tests[0].resolve(true)
  await flush()
  assert.deepEqual(f.commits, [next])
  assert.deepEqual(f.settings, next)
  assert.equal(f.visible(), false)
  assert.deepEqual(f.toasts, ['setting_sync_webdav_save_success'])
})

test('A05: failed test keeps edit contents and allows a retry without updating settings', async () => {
  const f = fixture()
  f.open(); f.edit(next); f.save()
  f.tests[0].reject(new Error('wrong password'))
  await flush(); f.render()
  assert.equal(f.visible(), true)
  assert.deepEqual(f.settings, old)
  assert.deepEqual(f.fields().map(node => node.props.value), Object.values(next))
  assert.ok(f.fields().every(node => !node.props.disabled))
  assert.deepEqual(f.toasts, ['setting_sync_webdav_save_failed'])
  f.save()
  f.tests[1].resolve(true)
  await flush()
  assert.deepEqual(f.commits, [next])
})

test('ordinary cancel discards edit; reopening reads current saved config', () => {
  const f = fixture()
  f.open(); f.edit(next); f.cancel('close')
  assert.equal(f.visible(), false)
  assert.deepEqual(f.commits, [])
  f.open()
  assert.deepEqual(f.fields().map(node => node.props.value), Object.values(old))
})

for (const source of ['footer', 'close']) {
  for (const testSucceeded of [false, true]) {
    test(`A07/A08/A09/A10: ${source} cancellation wins over ${testSucceeded ? 'successful' : 'failed'} connection response while choice is open`, async () => {
      const f = fixture()
      f.open(); f.edit(next); f.save(); f.cancel(source); f.cancel(source)
      assert.equal(f.confirmations.length, 1)
      if (testSucceeded) f.tests[0].resolve(true)
      else f.tests[0].reject(new Error('failed'))
      await flush()
      assert.deepEqual(f.commits, [])
      assert.deepEqual(f.toasts, [])
      assert.equal(f.visible(), true)
      f.confirmations[0].resolve(true)
      await flush()
      assert.equal(f.visible(), false)
      assert.equal(f.tests[0].signal.aborted, true)
      assert.deepEqual(f.settings, old)
      assert.deepEqual(f.commits, [])
      assert.deepEqual(f.toasts, [])
    })
  }
}

test('A09: confirm cancellation before network reply and reject stale completion after reopening', async () => {
  const f = fixture()
  f.open(); f.edit(next); f.save(); f.cancel()
  f.confirmations[0].resolve(true); await flush()
  assert.equal(f.tests[0].signal.aborted, true)
  f.open()
  f.tests[0].resolve(true); await flush()
  assert.equal(f.visible(), true)
  assert.deepEqual(f.commits, [])
  assert.deepEqual(f.settings, old)
})

test('A10: continue waiting commits successful response already returned, failure still stays editable', async () => {
  for (const succeeded of [false, true]) {
    const f = fixture()
    f.open(); f.edit(next); f.save(); f.cancel('close')
    if (succeeded) f.tests[0].resolve(true)
    else f.tests[0].reject(new Error('failed'))
    await flush()
    assert.deepEqual(f.commits, [])
    assert.deepEqual(f.toasts, [])
    f.confirmations[0].resolve(false); await flush(); f.render()
    assert.equal(f.tests[0].signal.aborted, false)
    assert.deepEqual(f.commits, succeeded ? [next] : [])
    assert.deepEqual(f.toasts, succeeded ? ['setting_sync_webdav_save_success'] : ['setting_sync_webdav_save_failed'])
    assert.equal(f.visible(), !succeeded)
  }
})

test('unmount aborts a pending test and discards late success', async () => {
  const f = fixture()
  f.open(); f.edit(next); f.save(); f.unmount()
  assert.equal(f.tests[0].signal.aborted, true)
  f.tests[0].resolve(true); await flush()
  assert.deepEqual(f.commits, [])
})

test('Dialog top close delegates to the same callback, and passes it to the Modal', () => {
  const hooks = fixtureHooks()
  const ref = {}
  const component = hooks.load(sharedDialogCode, {
    'react-native': { StyleSheet: { hairlineWidth: 1 }, View: 'View', TouchableOpacity: 'Close' },
    './Modal': { default: 'Modal' },
    '@/components/common/Icon': { Icon: 'Icon' },
    '@/utils/hooks': { useKeyboard: () => ({}), useWindowSize: () => ({ width: 400 }) },
    '@/utils/tools': { createStyle: x => x }, '@/utils/pixelRatio': { getPageScaleSoft: () => 1 },
    '@/store/theme/hook': { useTheme: () => ({}) }, './Text': { default: 'Text' },
  })
  let count = 0
  const callback = () => { count++ }
  const tree = hooks.render(component, { children: 'content', onRequestHide: callback }, ref)
  assert.equal(tree.props.onRequestHide, callback)
  assert.equal(tree.props.children.props.pointerEvents, 'box-none')
  find(tree, x => x.type === 'Close')[0].props.onPress()
  assert.equal(count, 1)
  const oldTree = hooks.render(component, { children: 'content' }, ref)
  assert.equal(oldTree.props.onRequestHide, undefined)
  assert.equal(oldTree.props.children.props.pointerEvents, undefined)
})

test('Modal Android back and backdrop delegate without hiding or onHide; default behavior unchanged', () => {
  for (const delegated of [false, true]) {
    const hooks = fixtureHooks()
    const ref = {}
    const component = hooks.load(modalCode, {
      'react-native': { Modal: 'NativeModal', TouchableWithoutFeedback: 'Backdrop', View: 'View' },
      '@/store/common/hook': { useStatusbarHeight: () => 0 },
      '@/store/setting/hook': { useSettingValue: () => false },
      '@/utils/nativeModules/utils': { setSystemBarsVisibility() {} },
    })
    let requested = 0
    let hidden = 0
    const props = { children: 'content', onHide: () => hidden++, ...(delegated ? { onRequestHide: () => requested++ } : {}) }
    const render = () => hooks.render(component, props, ref)
    render(); ref.current.setVisible(true)
    let tree = render()
    tree.props.onRequestClose()
    tree = render()
    assert.equal(tree.props.visible, delegated)
    assert.equal(hidden, delegated ? 0 : 1)
    assert.equal(requested, delegated ? 1 : 0)
    if (!delegated) { ref.current.setVisible(true); tree = render() }
    find(tree, node => node.type === 'Backdrop')[0].props.onPress()
    tree = render()
    assert.equal(tree.props.visible, delegated)
    assert.equal(hidden, delegated ? 0 : 2)
    assert.equal(requested, delegated ? 2 : 0)
    assert.equal(find(tree, node => node.type === 'View' && node.props.pointerEvents === 'box-none').length, delegated ? 1 : 0)
  }
})

test('locale strings are provided in both languages and configuration fields no longer live on main screen', () => {
  const source = read(base + 'index.tsx')
  assert.ok(!source.includes('onCommit='))
  assert.ok(!source.includes('webdavPassword'))
  assert.ok(source.includes('WebDAVConfigDialog'))
  for (const lang of ['zh-cn', 'zh-tw']) {
    const locale = JSON.parse(read('src/lang/' + lang + '.json'))
    for (const key of [...(read(base + 'WebDAVConfigDialog.tsx') + source).matchAll(/['"](setting_sync_webdav_\w+)['"]/g)].map(x => x[1])) {
      assert.equal(typeof locale[key], 'string', key)
    }
  }
})


const lxFixture = async (initialHost, enabled = false) => {
  const hooks = fixtureHooks()
  const setting = { 'sync.enable': enabled }
  const writes = [], connects = [], histories = [], disconnects = [], toasts = []
  const lx = hooks.load(compile(base + 'IsEnable.tsx'), {
    'react-native': { View: 'View' },
    '@/components/common/ConfirmAlert': { default: 'ConfirmAlert' },
    '@/components/common/Input': { default: 'Input' },
    '@/plugins/sync': { connectServer: (...args) => { connects.push(args) }, disconnectServer: () => { disconnects.push(true) } },
    '@/utils/nativeModules/utils': { getWIFIIPV4Address: async () => '127.0.0.1' },
    '@/utils/tools': { toast: msg => toasts.push(msg) },
    '@/lang': { useI18n: () => key => key },
    '@/core/common': { updateSetting: patch => Object.assign(setting, patch) },
    '@/utils/data': {
      getSyncHost: async () => initialHost,
      setSyncHost: async value => { writes.push(value) },
      addSyncHostHistory: async value => { histories.push(value) },
    },
    '@/core/sync': { setSyncMessage() {} },
    '@/store/setting/hook': { useSettingValue: key => setting[key] },
    '@/store/setting/state': { default: { setting } },
    '@/store/sync/hook': { useStatus: () => ({ message: '', status: false }) },
    '@/components/common/Text': { default: 'Text' },
    '@/plugins/sync/constants': { SYNC_CODE: { authFailed: 'auth', missingAuthCode: 'code', msgBlockedIp: 'ip' } },
    '../../prts/AkRow': { default: 'Row' },
    '../../prts/AkSwitch': { default: 'Switch' },
    '../../prts/useAk': { useAk: () => ({ ak: {}, s: x => x }) },
    './AkField': { default: 'Field' },
    './History': { default: 'History' },
  })
  let root
  const render = () => { root = hooks.render(lx, {}, null) }
  const item = type => type === 'Switch' ? find(root, n => n.type === 'Row')[0].props.right.props : find(root, n => n.type === type)[0].props
  render()
  await flush()
  render()
  return { render, item, setting, writes, connects, histories, disconnects }
}

test('LX host input is locked while enabled; a pending blur cannot change the connected address', async () => {
  const f = await lxFixture('https://server-a.invalid')
  const pendingInput = f.item('Field')
  pendingInput.onChangeText('https://server-b.invalid')
  f.render()
  // Enable before blur: the actual draft is saved and used by the connection once.
  f.item('Switch').onChange(true)
  f.render()
  assert.deepEqual(f.connects, [['https://server-b.invalid']])
  assert.deepEqual(f.writes, ['https://server-b.invalid'])
  assert.deepEqual(f.histories, ['https://server-b.invalid'])
  assert.equal(f.item('Field').disabled, true)
  assert.equal(f.item('Field').value, 'https://server-b.invalid')
  pendingInput.onCommit('https://server-c.invalid')
  f.item('History').setHost('https://server-c.invalid')
  assert.deepEqual(f.writes, ['https://server-b.invalid'])
  f.item('Switch').onChange(false)
  f.render()
  assert.equal(f.item('Field').disabled, false)
  f.item('Field').onChangeText('https://server-c.invalid')
  f.item('Field').onCommit('https://server-c.invalid')
  f.render()
  f.item('Switch').onChange(true)
  assert.deepEqual(f.connects, [['https://server-b.invalid'], ['https://server-c.invalid']])
  assert.deepEqual(f.writes, ['https://server-b.invalid', 'https://server-c.invalid'])
})

test('a legacy enabled LX configuration with no address can always be disabled', async () => {
  const f = await lxFixture('', true)
  assert.equal(f.item('Field').disabled, true)
  assert.equal(f.item('Switch').disabled, false)
  f.item('Switch').onChange(false)
  f.render()
  assert.equal(f.setting['sync.enable'], false)
  assert.equal(f.item('Field').disabled, false)
  assert.equal(f.item('Switch').disabled, true)
  assert.equal(f.disconnects.length, 1)
  assert.equal(f.writes.length, 0)
  f.item('ConfirmAlert').onConfirm()
  assert.equal(f.connects.length, 0)
})

test('actual AkField disable prevents TextInput editing and commit callbacks', () => {
  const hooks = fixtureHooks()
  const field = hooks.load(compile(base + 'AkField.tsx'), {
    'react-native': { TextInput: 'TextInput', View: 'View', StyleSheet: { hairlineWidth: 1 } },
    '@/components/common/Text': { default: 'Text' },
    '@/components/common/SvgIcon': { SvgIcon: 'Icon' },
    '@/lang/zhTw': { localizeZhTw: text => text },
    '../../prts/useAk': { useAk: () => ({ ak: {}, s: x => x }) },
  })
  const updates = []
  const root = hooks.render(field, { value: 'https://server-a.invalid', disabled: true,
    onChangeText: v => updates.push(v), onCommit: v => updates.push(v), onSubmitEditing: () => updates.push('submit') })
  const input = find(root, n => n.type === 'TextInput')[0].props
  assert.equal(input.editable, false)
  input.onChangeText('https://server-b.invalid')
  input.onBlur()
  input.onSubmitEditing()
  assert.deepEqual(updates, [])
})
