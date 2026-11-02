//
//   1) `var value=Number.isNaN(props.value)||!props.value?undefined:props.value;`
//   2) `var _useState=(0,_react.useState)(props.value||props.minimumValue||DEFAULT)`
//
//

const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const TARGET = path.join(
  ROOT,
  'node_modules',
  '@react-native-community',
  'slider',
  'dist',
  'Slider.js'
)

const REPLACEMENTS = [
  {
    from: 'var _useState=(0,_react.useState)(props.value||props.minimumValue||_constants.constants.SLIDER_DEFAULT_INITIAL_VALUE)',
    to: "var _useState=(0,_react.useState)(typeof props.value==='number'?props.value:props.minimumValue||_constants.constants.SLIDER_DEFAULT_INITIAL_VALUE)",
  },
  {
    from: 'var value=Number.isNaN(props.value)||!props.value?undefined:props.value;',
    to: 'var value=Number.isNaN(props.value)?undefined:props.value;',
  },
]

if (!fs.existsSync(TARGET)) {
  console.log('[slider-patch] @react-native-community/slider 未安装，跳过。')
  process.exit(0)
}

let code = fs.readFileSync(TARGET, 'utf8')

const alreadyPatched = REPLACEMENTS.every((r) => code.includes(r.to))
if (alreadyPatched) {
  console.log('[slider-patch] 已应用过，跳过。')
  process.exit(0)
}

let changed = false
for (const r of REPLACEMENTS) {
  if (!code.includes(r.from)) {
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
