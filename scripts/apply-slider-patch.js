// 修复 @react-native-community/slider@4.5.6 的两个 falsy 短路 bug。
//
// 根因：该库用 `!props.value` / `props.value ||` 判断「是否传入 value」，
// 但 0 在 JS 里是 falsy，于是 value=0（均衡器某频段为 0dB、音效高音为 0dB 中心位）时：
//   1) `var value=Number.isNaN(props.value)||!props.value?undefined:props.value;`
//      → value 被改成 undefined，原生滑块退化为「非受控」并落到 minimumValue（最左/最下）。
//   2) `var _useState=(0,_react.useState)(props.value||props.minimumValue||DEFAULT)`
//      → 内部初始 currentValue = 0 || minimumValue = minimumValue，初始就停在最小值而非中心。
// 表现：高音滑块默认 db=0（应居中 0dB）却显示在最左 -12dB 处；均衡器某频段为 0 时同理错位。
//
// 修复：去掉对 0 的 falsy 误判，改为「typeof === 'number' 才用传入值，否则回退 minimumValue」，
// 并去掉 value 行的 `!props.value`（仅保留 NaN 判断），让 0 能正确下发到原生。
//
// 在 package.json 的 postinstall 中调用，保证每次 npm install 后修复仍在。
// 幂等：已打过补丁则跳过，避免重复替换。

const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const TARGET = path.join(ROOT, 'node_modules', '@react-native-community', 'slider', 'dist', 'Slider.js')

// 原始（buggy）片段 -> 修正片段
const REPLACEMENTS = [
  {
    // 内部初始 currentValue：0 必须被当作有效值，不能用 || 短路丢弃
    from: 'var _useState=(0,_react.useState)(props.value||props.minimumValue||_constants.constants.SLIDER_DEFAULT_INITIAL_VALUE)',
    to: 'var _useState=(0,_react.useState)(typeof props.value===\'number\'?props.value:props.minimumValue||_constants.constants.SLIDER_DEFAULT_INITIAL_VALUE)',
  },
  {
    // 下发给原生的 value：仅 NaN 时转 undefined（非受控），0 必须原样下发
    from: 'var value=Number.isNaN(props.value)||!props.value?undefined:props.value;',
    to: 'var value=Number.isNaN(props.value)?undefined:props.value;',
  },
]

if (!fs.existsSync(TARGET)) {
  console.log('[slider-patch] @react-native-community/slider 未安装，跳过。')
  process.exit(0)
}

let code = fs.readFileSync(TARGET, 'utf8')

// 幂等检查：两个修正片段都已存在则视为已打补丁
const alreadyPatched = REPLACEMENTS.every((r) => code.includes(r.to))
if (alreadyPatched) {
  console.log('[slider-patch] 已应用过，跳过。')
  process.exit(0)
}

let changed = false
for (const r of REPLACEMENTS) {
  if (!code.includes(r.from)) {
    // 若「原始片段」不在但「修正片段」在，说明已被别的方式修过，跳过该项
    if (!code.includes(r.to)) {
      console.warn('[slider-patch] 未找到预期片段，跳过一项：', r.from.slice(0, 60))
    }
    continue
  }
  code = code.replace(r.from, r.to)
  changed = true
}

if (changed) {
  fs.writeFileSync(TARGET, code, 'utf8')
  console.log('[slider-patch] 已修复 @react-native-community/slider 的 falsy value bug。')
} else {
  console.log('[slider-patch] 无需修改（片段已变更或未匹配）。')
}
