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
  console.log('[slider-patch] @react-native-community/slider not installed, skipped.')
  process.exit(0)
}

let code = fs.readFileSync(TARGET, 'utf8')

const alreadyPatched = REPLACEMENTS.every((r) => code.includes(r.to))
if (alreadyPatched) {
  console.log('[slider-patch] already applied, skipped.')
  process.exit(0)
}

let changed = false
for (const r of REPLACEMENTS) {
  if (!code.includes(r.from)) {
    if (!code.includes(r.to)) {
      console.warn('[slider-patch] expected snippet not found, skipped one:', r.from.slice(0, 60))
    }
    continue
  }
  code = code.replace(r.from, r.to)
  changed = true
}

if (changed) {
  fs.writeFileSync(TARGET, code, 'utf8')
  console.log('[slider-patch] fixed @react-native-community/slider falsy value bug.')
} else {
  console.log('[slider-patch] nothing to change, snippet changed or unmatched.')
}
