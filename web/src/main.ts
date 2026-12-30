import { PRESETS, formatBytes, formatDuration, planCompression, type Plan } from '../../src/shared/planner'
import type { VideoInfo } from '../../src/shared/types'
import { DESKTOP_URL, downloadName, sizeGuard } from '../logic'
import { compress, probe } from './compress'

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const drop = $('drop'), fileInput = $<HTMLInputElement>('file'), presetsEl = $('presets'), custom = $<HTMLInputElement>('custom')
const card = $('file-card'), notes = $('notes'), statusEl = $('status'), bar = $('bar'), startBtn = $<HTMLButtonElement>('start')
const cancelBtn = $('cancel'), dl = $<HTMLAnchorElement>('download')

let file: File | undefined
let info: VideoInfo | undefined
let plan: Plan | undefined
let targetMB: number = PRESETS[0].mb
let abort: AbortController | undefined
let blobUrl: string | undefined

function note(text: string, cls = '', link = false): void {
  const d = document.createElement('div')
  d.className = `note ${cls}`
  d.textContent = text
  if (link) {
    const a = document.createElement('a')
    a.href = DESKTOP_URL
    a.textContent = 'Get the Windows desktop app'
    d.append(' ', a, '.')
  }
  notes.append(d)
}

function renderPresets(): void {
  presetsEl.replaceChildren()
  for (const p of PRESETS) {
    const b = document.createElement('button')
    b.className = p.mb === targetMB && custom.dataset.on !== '1' ? 'active' : ''
    b.append(p.label)
    const s = document.createElement('small')
    s.textContent = `${p.mb} MB`
    b.append(s)
    b.onclick = () => { custom.dataset.on = ''; targetMB = p.mb; refresh() }
    presetsEl.append(b)
  }
}

function refresh(): void {
  renderPresets()
  notes.replaceChildren()
  dl.hidden = true
  plan = undefined
  startBtn.disabled = true
  if (!file) return
  const guard = sizeGuard(file.size)
  if (guard === 'block') {
    note('This file is over about 2 GB, which is too big for a browser tab.', 'bad', true)
    return
  }
  if (guard === 'warn') note('This file is over about 1 GB. It may be slow or run out of memory in a browser.', '', true)
  if (!info) return
  plan = planCompression({ ...info, targetMB })
  if (plan.skip) { note(plan.warnings[0]); return }
  for (const w of plan.warnings) note(w, plan.feasible ? '' : 'bad')
  if (plan.feasible) {
    note(`Plan: ${plan.width}x${plan.height} at ${Math.round(plan.fps)} fps, about ${Math.round(plan.videoBps / 1000)} kbps video. Expected quality: ${plan.quality}.`)
    startBtn.disabled = false
  }
}

async function pick(f: File): Promise<void> {
  file = f
  info = undefined
  card.hidden = false
  $('name').textContent = f.name
  $('meta').textContent = formatBytes(f.size)
  statusEl.className = 'status'
  statusEl.textContent = ''
  refresh()
  if (sizeGuard(f.size) === 'block') return
  statusEl.textContent = 'Reading video details (first load downloads about 30 MB of ffmpeg, once)...'
  try {
    const i = await probe(f)
    if (file !== f) return
    info = i
    $('meta').textContent = `${formatBytes(f.size)} · ${formatDuration(i.durationSec)} · ${i.width}x${i.height}`
    statusEl.textContent = ''
    refresh()
  } catch (e) {
    statusEl.className = 'status error'
    statusEl.textContent = e instanceof Error ? e.message : String(e)
  }
}

function setBusy(busy: boolean): void {
  startBtn.hidden = busy
  cancelBtn.hidden = !busy
  bar.hidden = !busy
}

startBtn.onclick = async () => {
  if (!file || !info || !plan) return
  const f = file, p = plan, mb = targetMB
  abort = new AbortController()
  setBusy(true)
  dl.hidden = true
  statusEl.className = 'status'
  const t0 = Date.now()
  const fill = bar.firstElementChild as HTMLElement
  try {
    const r = await compress(f, info, p, ({ fraction, attempt }) => {
      fill.style.width = `${(fraction * 100).toFixed(1)}%`
      const elapsed = (Date.now() - t0) / 1000
      const eta = fraction > 0.03 ? ` · about ${formatDuration((elapsed / fraction) - elapsed)} left` : ''
      statusEl.textContent = `Compressing${attempt ? ` (retry ${attempt}, first try was too big)` : ''}: ${Math.round(fraction * 100)}%${eta}`
    }, abort.signal)
    if (!r.fits) {
      statusEl.className = 'status error'
      statusEl.textContent = `Result is ${formatBytes(r.bytes)}, still over ${mb} MB after retries. Pick a larger target.`
      return
    }
    if (blobUrl) URL.revokeObjectURL(blobUrl)
    blobUrl = URL.createObjectURL(r.blob!)
    dl.href = blobUrl
    dl.download = downloadName(f.name, mb)
    dl.textContent = `Download ${dl.download} (${formatBytes(r.bytes)})`
    dl.hidden = false
    statusEl.className = 'status done'
    statusEl.textContent = `Done: ${formatBytes(f.size)} to ${formatBytes(r.bytes)}.`
  } catch (e) {
    statusEl.className = 'status error'
    statusEl.textContent = abort.signal.aborted ? 'Cancelled.' : e instanceof Error ? e.message : String(e)
  } finally {
    setBusy(false)
    fill.style.width = '0'
  }
}
cancelBtn.onclick = () => abort?.abort()

custom.oninput = () => {
  const v = Number(custom.value)
  if (v >= 1) { custom.dataset.on = '1'; targetMB = v; refresh() }
}
drop.onclick = () => fileInput.click()
drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.click() }
fileInput.onchange = () => { if (fileInput.files?.[0]) void pick(fileInput.files[0]) }
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over') }
drop.ondragleave = () => drop.classList.remove('over')
drop.ondrop = (e) => {
  e.preventDefault()
  drop.classList.remove('over')
  if (e.dataTransfer?.files[0]) void pick(e.dataTransfer.files[0])
}
refresh()
