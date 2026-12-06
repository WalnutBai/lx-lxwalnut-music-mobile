import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const revision = 'fe2f2a86a1ffba669f3964555550beacb9bb0140'
const script = dirname(fileURLToPath(import.meta.url))
const lx = resolve(script, '../..')
if (!process.argv[2]) throw new Error('Usage: node scripts/folia-renderer/build.mjs <Folia source directory>')
const folia = resolve(process.argv[2])
if (existsSync(join(folia, '.git'))) {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: folia, encoding: 'utf8' }).trim()
  if (head !== revision) throw new Error(`Expected Folia ${revision}, received ${head}`)
} else if (basename(folia) !== `folia-sonnet-${revision}`) {
  throw new Error(`Use a pinned Git checkout or the extracted source archive folder folia-sonnet-${revision}`)
}

const vite = join(folia, 'node_modules/vite/bin/vite.js')
if (!existsSync(vite)) throw new Error('Install the Folia lockfile dependencies with Node 24 and npm ci --ignore-scripts first')
const entry = join(folia, 'lx-folia')
const publicDir = join(entry, 'public')
mkdirSync(join(publicDir, 'jizura'), { recursive: true })
mkdirSync(join(publicDir, 'fonts'), { recursive: true })
for (const file of ['index.html', 'main.tsx', 'preferences.ts', 'settings.tsx', 'settings.css', 'assets.ts', 'useClassicViewportFit.ts', 'vite.config.ts']) {
  copyFileSync(join(script, file), join(entry, file))
}
copyFileSync(join(lx, 'src/screens/PlayDetail/folia/playback.ts'), join(entry, 'playback.ts'))
copyFileSync(join(lx, 'src/screens/PlayDetail/folia/typography.ts'), join(entry, 'typography.ts'))
for (const file of ['jizura/jizura.engine.js', 'icon.svg']) {
  copyFileSync(join(folia, 'public', file), join(publicDir, file))
}
for (const file of ['InterVariable.woff2', 'OFL-Inter.txt']) {
  copyFileSync(join(script, 'fonts', file), join(publicDir, 'fonts', file))
}

// The stock text-PV frame asks Google Fonts for the host font. Supply its default font locally.
const renderPage = readFileSync(join(folia, 'public/jizura/render.html'), 'utf8')
const fontDownload = /                const linkId = `host-font-[^\n]+\n[\s\S]+?(?=                await document\.fonts\.load)/
if (!fontDownload.test(renderPage)) throw new Error('Folia PV font loading code changed')
const pvHead = `<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'">
<style>@font-face{font-family:Inter;src:url('/fonts/InterVariable.woff2') format('woff2');font-weight:100 900;font-display:swap}</style>`
writeFileSync(join(publicDir, 'jizura/render.html'), renderPage.replace('<head>', pvHead).replace(fontDownload, ''))
const editorPage = readFileSync(join(folia, 'public/jizura/editor.html'), 'utf8')
const editorHead = `<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'">`
writeFileSync(join(publicDir, 'jizura/editor.html'), editorPage.replace('<head>', editorHead))
copyFileSync(join(folia, 'LICENSE'), join(publicDir, 'LICENSE-Folia.txt'))
const upstreamSource = `https://github.com/Folia-CE/folia-sonnet/tree/${revision}`
const lxSource = process.env.FOLIA_LX_SOURCE_URL
writeFileSync(join(publicDir, 'FOLIA-SOURCE.txt'),
  `Folia upstream: ${upstreamSource}\n` +
    (lxSource ? `LX integration, renderer changes and build scripts: ${lxSource}\n` : ''))

const assets = join(lx, '.tmp/folia-assets')
mkdirSync(assets, { recursive: true })
const staging = mkdtempSync(join(lx, '.tmp/folia-build-'))
try {
  execFileSync(process.execPath, [vite, 'build', '--config', join(entry, 'vite.config.ts'), '--outDir', staging, '--emptyOutDir'], {
    cwd: folia,
    stdio: 'inherit',
  })
  renameSync(join(staging, 'lx-folia/index.html'), join(staging, 'index.html'))
  const destination = join(assets, 'folia')
  const previous = `${staging}-previous`
  if (existsSync(destination)) renameSync(destination, previous)
  try {
    renameSync(staging, destination)
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, destination)
    throw error
  }
  rmSync(previous, { recursive: true, force: true })
  console.log(`Folia assets: ${destination}`)
} finally {
  rmSync(staging, { recursive: true, force: true })
}
