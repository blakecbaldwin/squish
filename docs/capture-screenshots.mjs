// Usage: npm run build && npm i --no-save playwright && npx playwright install chromium-headless-shell && node docs/capture-screenshots.mjs
// Renders the built UI with a mocked window.squish API and saves PNGs to docs/screenshots/.
import { chromium } from 'playwright'
import http from 'node:http'
import { mkdir, readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
await mkdir('docs/screenshots', { recursive: true })
const root = join(process.cwd(), 'out/renderer')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const srv = http.createServer(async (q, r) => {
  const f = join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0])
  try { r.writeHead(200, { 'content-type': types[extname(f)] ?? 'text/plain' }); r.end(await readFile(f)) } catch { r.writeHead(404); r.end() }
}).listen(8787, '127.0.0.1')

const mock = () => {
  const infos = {
    'C:\\Videos\\Screen Recording 2026-12-01.mp4': { name: 'Screen Recording 2026-12-01.mp4', sizeBytes: 1.1e9, durationSec: 612, width: 1920, height: 1080, fps: 60, hasAudio: true, bitrate: 14e6 },
    'C:\\Videos\\phone clip.mov': { name: 'phone clip.mov', sizeBytes: 220e6, durationSec: 95, width: 1080, height: 1920, fps: 30, hasAudio: true, bitrate: 18e6 },
    'C:\\Videos\\lecture.mkv': { name: 'lecture.mkv', sizeBytes: 900e6, durationSec: 1500, width: 1920, height: 1080, fps: 30, hasAudio: true, bitrate: 5e6 }
  }
  let cb = () => {}
  window.__emit = (e) => cb(e)
  window.squish = {
    pickFiles: async () => Object.keys(infos),
    pathForFile: () => '',
    probe: async (ps) => ps.map((p) => ({ path: p, info: { path: p, ...infos[p] } })),
    gpu: async () => ({ available: true, reason: '' }),
    getSettings: async () => ({ presetId: 'nitro', customMB: 100, codec: 'h264', useGpu: false }),
    saveSettings: async () => {}, start: async () => {}, cancel: async () => {}, openFolder: async () => {},
    onEvent: (f) => { cb = f; return () => {} }
  }
}
const b = await chromium.launch()
try {
  // Default desktop width, scaled to 1200px-wide PNGs.
  const p = await b.newPage({ viewport: { width: 900, height: 720 }, deviceScaleFactor: 4 / 3 })
  await p.addInitScript(mock)
  await p.goto('http://127.0.0.1:8787/')
  await p.waitForTimeout(200)

  const capture = async (name) => {
    await p.mouse.move(0, 0)
    await p.evaluate(() => document.activeElement?.blur())
    // Use a tall enough window to show the whole queue above the fixed footer.
    const height = await p.evaluate(() => {
      const bottom = document.querySelector('main').getBoundingClientRect().bottom
      return Math.max(720, Math.ceil(bottom / 3) * 3)
    })
    await p.setViewportSize({ width: 900, height })
    await p.evaluate(() => document.fonts.ready)
    await p.waitForTimeout(300)
    await p.screenshot({ path: `docs/screenshots/${name}.png`, animations: 'disabled' })
  }

  await capture('empty')
  await p.click('#drop'); await p.waitForTimeout(300)
  await capture('desktop-ready')

  await p.click('#start')
  await p.evaluate(() => {
    window.__emit({ path: 'C:\\Videos\\Screen Recording 2026-12-01.mp4', status: 'done', fraction: 1, outputPath: 'C:\\Videos\\Screen Recording 2026-12-01-squished-50MB.mp4', outputBytes: 49.1e6, message: '1.10 GB to 49.1 MB.' })
    window.__emit({ path: 'C:\\Videos\\phone clip.mov', status: 'encoding', fraction: 0.62, etaSec: 38, pass: 2, passes: 2, encoder: 'libx264' })
  })
  await capture('desktop-progress')
} finally {
  await b.close()
  srv.close()
}
