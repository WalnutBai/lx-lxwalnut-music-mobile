const fs = require('fs')
const b = require('@babel/core')

const f = 'src/components/MusicMultiAddModal/MusicMultiAddModal.tsx'
const c = fs.readFileSync(f, 'utf8')
const lines = c.split('\n')

console.log('first bytes:', [...c.slice(0, 3)].map((ch) => ch.charCodeAt(0)).join(','))
console.log('backticks:', (c.match(/`/g) || []).length)
console.log('braces:', (c.match(/{/g) || []).length, (c.match(/}/g) || []).length)
console.log('line60 col40-70:', JSON.stringify(lines[59].slice(40, 70)))

const tryParse = (label, src) => {
  try {
    b.parseSync(src, {
      filename: 'x.tsx',
      presets: [['@babel/preset-typescript', { isTSX: true, allExtensions: true }]],
      plugins: ['@babel/plugin-syntax-jsx'],
      babelrc: false,
      configFile: false,
    })
    console.log('OK', label)
  } catch (e) {
    console.log('FAIL', label, e.message.split('\n')[0])
  }
}

tryParse('head59', lines.slice(0, 59).join('\n') + '\nconst __x = 1\n')
tryParse('no-panel', lines.filter((l) => !l.includes('AnimatedSlideUpPanel')).join('\n'))
tryParse('render-only', 'const A = () => (\n' + lines.slice(340).join('\n'))
