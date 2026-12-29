import { build, transform } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { filename, plugins } from './src/catalog.mjs'

process.chdir(dirname(fileURLToPath(import.meta.url)))
const text = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const sha = data => createHash('sha256').update(data).digest('hex')
const license = text('vendor/esbuild-MIT.txt').trim()
const targets = ['chrome99', 'safari15.4', 'firefox100']
const manifest = {}
const scripts = []
const entries = {
  network: ['views', 'mountRadio'],
  state: ['views', 'mountState', 'vitals'],
  traffic: ['ledger-log', 'mountLedger', 'traffic'],
  tools: ['diagnostics', 'mountTools']
}

mkdirSync('dist/plugins', { recursive: true })
mkdirSync('qa', { recursive: true })

const styles = {
  name: 'inline-styles',
  setup(builder) {
    builder.onLoad({ filter: /\.css$/ }, async ({ path }) => {
      const result = await transform(text(path), {
        loader: 'css', minify: true, target: targets, charset: 'utf8'
      })
      return { loader: 'text', contents: result.code.trim() }
    })
  }
}

async function bundle(id, name, contents) {
  const result = await build({
    stdin: { contents, resolveDir: process.cwd(), sourcefile: 'entry.mjs', loader: 'js' },
    platform: 'browser', target: targets, format: 'iife', charset: 'utf8',
    plugins: [styles], bundle: true, write: false, minify: true, metafile: true,
    define: { __QL_GROUP__: JSON.stringify(id) }, legalComments: 'none'
  })
  const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs)
  if (inputs.some(key => key !== 'entry.mjs' && !key.startsWith('src/'))) {
    throw new Error('Unexpected dependency in ' + name)
  }
  const code = '/* ' + name + ' | 澄流 2.0.0\nesbuild 0.25.12\n' + license + '\n*/\n' +
    result.outputFiles[0].text.trim()
  if (/<\/?script\b|<!--|-->|KANO_PLUGIN_(?:START|END)|kano_disabled/i.test(code)) {
    throw new Error('Invalid script boundary in ' + name)
  }
  const script = '<script>\n' + code + '\n</script>'
  manifest[id] = { scriptSHA256: sha(script), sourceFiles: inputs.filter(k => k.startsWith('src/')) }
  return script
}

for (const plugin of plugins) {
  const [module, mount, css] = entries[plugin.id]
  const entry = [
    'import {boot} from "./src/main.mjs";',
    `import {${mount}} from "./src/${module}.mjs";`,
    css ? `import extra from "./src/${css}.css";` : 'const extra="";',
    `boot(${JSON.stringify(plugin)},${mount},extra);`
  ].join('\n')
  const name = filename(plugin)
  const script = await bundle(plugin.id, name, entry)
  const payload = `<!-- [KANO_PLUGIN_START] ${name} -->\n${script}\n<!-- [KANO_PLUGIN_END] ${name} -->\n`
  scripts.push(script)
  writeFileSync('dist/plugins/' + name, payload)
  Object.assign(manifest[plugin.id], { filename: name, sha256: sha(payload), bytes: Buffer.byteLength(payload) })
}

// The preview uses the exact released scripts, running against fictional fixtures.
const files = ['usage.csv', 'events.log', 'readout.txt', 'daily.json', 'traffic_device_limits.json']
const samples = Object.fromEntries(files.map(file => [file, text('samples/' + file)]))
const fixture = await bundle('sim', 'Local preview',
  'import {initDemo} from "./src/demo.mjs";initDemo(' + JSON.stringify(samples) + ');')
const preview = text('src/preview.html')
  .replace('<!-- FIXTURES -->', () => fixture)
  .replace('<!-- BUNDLES -->', () => scripts.join('\n'))
for (const script of scripts) {
  if (preview.split(script).length !== 2) throw new Error('Preview script mismatch')
}
writeFileSync('dist/Preview.html', preview)
Object.assign(manifest.sim, { sha256: sha(preview), bytes: Buffer.byteLength(preview) })
writeFileSync('qa/build.json', JSON.stringify(manifest, null, 2) + '\n')
for (const [name, item] of Object.entries(manifest)) {
  console.log(name, item.bytes, 'bytes', item.sha256)
}
