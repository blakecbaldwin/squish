// Copies ffmpeg.wasm cores from node_modules into web/public/ffmpeg so the site self-hosts them.
// Cloudflare static assets cap files at 25 MiB and the wasm is ~33 MB, so it is split into 20 MiB parts
// (the browser re-joins them, see src/compress.ts).
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const PART = 20 * 1024 * 1024
for (const [dir, pkg] of [['st', 'core'], ['mt', 'core-mt']]) {
  const src = join(root, 'node_modules/@ffmpeg', pkg, 'dist/esm')
  const out = join(root, 'web/public/ffmpeg', dir)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  copyFileSync(join(src, 'ffmpeg-core.js'), join(out, 'ffmpeg-core.js'))
  const wasm = readFileSync(join(src, 'ffmpeg-core.wasm'))
  const parts = Math.ceil(wasm.length / PART)
  for (let i = 0; i < parts; i++) writeFileSync(join(out, `ffmpeg-core.wasm.part${i}`), wasm.subarray(i * PART, (i + 1) * PART))
  writeFileSync(join(out, 'wasm-parts.json'), JSON.stringify({ parts }))
  console.log(`${dir}: ${parts} wasm parts`)
}
