import { build } from 'esbuild'
import { copyFileSync, mkdirSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
const common = { bundle: true, logLevel: 'warning', target: 'es2023' }
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.mjs', platform: 'node', format: 'esm', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/renderer/app.ts'], outfile: 'dist/app.js', platform: 'browser', format: 'iife' }),
])
copyFileSync('assets/simge.png', 'dist/simge.png')
for (const f of ['index.html', 'style.css']) copyFileSync(`src/renderer/${f}`, `dist/${f}`)
