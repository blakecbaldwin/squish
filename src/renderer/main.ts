import { PRESETS, formatBytes, formatDuration, planCompression } from '../shared/planner'
import type { Codec, JobEvent, JobStatus, Settings, VideoInfo } from '../shared/types'

const api = window.squish
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

interface Item {
  path: string
  info?: VideoInfo
  error?: string
  status: JobStatus
  inRun?: boolean
  event?: JobEvent
}

const items: Item[] = []
let busy = false
let settings: Settings = { presetId: 'discord', customMB: 100, codec: 'h264', useGpu: false }

function targetMB(): number {
  if (settings.presetId === 'custom') return Math.max(1, settings.customMB || 1)
  return PRESETS.find((p) => p.id === settings.presetId)?.mb ?? 10
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function save(): void {
  void api.saveSettings(settings)
}

function renderPresets(): void {
  const box = $('presets')
  box.replaceChildren()
  for (const p of PRESETS) {
    const b = el('button', settings.presetId === p.id ? 'active' : '', p.label)
    b.append(el('small', '', `${p.mb} MB`))
    b.onclick = () => {
      settings.presetId = p.id
      save()
      renderAll()
    }
    box.append(b)
  }
}

function planFor(info: VideoInfo) {
  return planCompression({ ...info, targetMB: targetMB(), codec: settings.codec })
}

function renderFile(it: Item): HTMLElement {
  const card = el('div', 'file')
  const top = el('div', 'top')
  top.append(el('div', 'name', it.path.split(/[\\/]/).pop() ?? it.path))
  if (it.info) {
    const i = it.info
    top.append(el('div', 'meta', `${formatDuration(i.durationSec)} · ${i.width}x${i.height} · ${formatBytes(i.sizeBytes)}`))
  }
  card.append(top)

  if (it.error) {
    card.append(el('div', 'status error', it.error))
    return card
  }
  if (!it.info) {
    card.append(el('div', 'status', 'Reading file...'))
    return card
  }

  if (it.status === 'queued') {
    const p = planFor(it.info)
    if (p.skip) {
      card.append(el('div', 'status done', p.warnings[0]))
    } else if (!p.feasible) {
      card.append(el('div', 'note bad', p.warnings[0]))
    } else {
      const audio = it.info.hasAudio ? `${p.audioBps / 1000}k${p.mono ? ' mono' : ''} audio` : 'no audio'
      card.append(
        el('div', 'plan', `Output ${p.width}x${p.height} · ${Math.round(p.fps)} fps · ${Math.round(p.videoBps / 1000)} kbps video · ${audio} · quality ${p.quality}`)
      )
      for (const w of p.warnings) card.append(el('div', 'note', w))
    }
    if (!busy) {
      const rm = el('button', 'remove', 'x')
      rm.title = 'Remove'
      rm.onclick = () => {
        items.splice(items.indexOf(it), 1)
        renderAll()
      }
      top.append(rm)
    }
    return card
  }

  const ev = it.event
  if (it.status === 'encoding') {
    const f = ev?.fraction ?? 0
    const eta = ev?.etaSec != null ? ` · about ${formatDuration(ev.etaSec)} left` : ''
    card.append(el('div', 'status', `Pass ${ev?.pass ?? 1} of ${ev?.passes ?? 2} · ${Math.round(f * 100)}%${eta}${ev?.encoder ? ' · ' + ev.encoder : ''}`))
    const bar = el('div', 'bar')
    const fill = el('i')
    fill.style.width = `${Math.round(f * 100)}%`
    bar.append(fill)
    card.append(bar)
  } else if (it.status === 'done') {
    const row = el('div', 'row')
    row.append(el('div', 'status done', ev?.message ?? 'Done.'))
    const open = el('button', '', 'Open folder')
    open.onclick = () => ev?.outputPath && void api.openFolder(ev.outputPath)
    row.append(open)
    card.append(row)
  } else {
    const msg = it.status === 'probing' ? 'Reading file...' : (ev?.message ?? it.status)
    card.append(el('div', it.status === 'error' ? 'status error' : it.status === 'skipped' ? 'status done' : 'status', msg))
  }
  return card
}

function renderAll(): void {
  renderPresets()
  ;($<HTMLInputElement>('custom')).value = String(settings.customMB)
  ;($<HTMLSelectElement>('codec')).value = settings.codec
  ;($<HTMLInputElement>('gpu')).checked = settings.useGpu
  const files = $('files')
  files.replaceChildren(...items.map(renderFile))
  const ready = items.filter((i) => i.info && i.status === 'queued')
  $('start').toggleAttribute('disabled', busy || ready.length === 0)
  $('cancel').hidden = !busy
  $('start').hidden = busy
  $('clear').hidden = busy || items.length === 0
  $('hint').textContent = busy ? 'Working. Originals are never changed.' : ready.length ? `${ready.length} file${ready.length > 1 ? 's' : ''} ready · target ${targetMB()} MB` : ''
}

async function addPaths(paths: string[]): Promise<void> {
  const fresh = paths.filter((p) => !items.some((i) => i.path === p))
  for (const p of fresh) items.push({ path: p, status: 'queued' })
  renderAll()
  const res = await api.probe(fresh)
  for (const r of res) {
    const it = items.find((i) => i.path === r.path)
    if (it) {
      it.info = r.info
      it.error = r.error
    }
  }
  renderAll()
}

function onEvent(e: JobEvent): void {
  const it = items.find((i) => i.path === e.path)
  if (!it) return
  it.status = e.status
  if (e.status !== 'queued') it.inRun = true
  it.event = e
  busy = items.some((i) => i.inRun && ['queued', 'probing', 'encoding'].includes(i.status))
  renderAll()
}

function start(): void {
  const queue = items.filter((i) => i.info && !i.error && i.status === 'queued')
  if (!queue.length) return
  for (const i of queue) i.inRun = true
  busy = true
  renderAll()
  void api.start({ paths: queue.map((i) => i.path), targetMB: targetMB(), codec: settings.codec, useGpu: settings.useGpu })
}

async function init(): Promise<void> {
  settings = await api.getSettings()
  const gpu = await api.gpu()
  $('gpuRow').hidden = !gpu.available
  if (!gpu.available) settings.useGpu = false

  const drop = $('drop')
  drop.onclick = async () => {
    const paths = await api.pickFiles()
    if (paths.length) void addPaths(paths)
  }
  drop.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && drop.click()
  // Never let a stray drop navigate the window.
  for (const t of ['dragover', 'drop']) window.addEventListener(t, (e) => e.preventDefault())
  drop.addEventListener('dragover', () => drop.classList.add('over'))
  drop.addEventListener('dragleave', () => drop.classList.remove('over'))
  drop.addEventListener('drop', (e) => {
    drop.classList.remove('over')
    const paths = [...(e.dataTransfer?.files ?? [])].map((f) => api.pathForFile(f)).filter(Boolean)
    if (paths.length) void addPaths(paths)
  })

  $<HTMLInputElement>('custom').oninput = (e) => {
    settings.customMB = Number((e.target as HTMLInputElement).value)
    settings.presetId = 'custom'
    if (settings.customMB >= 1 && settings.customMB <= 100000) save()
    renderAll()
  }
  $<HTMLSelectElement>('codec').onchange = (e) => {
    settings.codec = (e.target as HTMLSelectElement).value as Codec
    save()
    renderAll()
  }
  $<HTMLInputElement>('gpu').onchange = (e) => {
    settings.useGpu = (e.target as HTMLInputElement).checked
    save()
  }
  $('licenses').onclick = () => void api.openLicenses()
  $('start').onclick = start
  $('cancel').onclick = () => void api.cancel()
  $('clear').onclick = () => {
    items.length = 0
    renderAll()
  }
  api.onEvent(onEvent)
  renderAll()
}

void init()

declare global {
  interface Window {
    squish: import('../shared/types').SquishApi
  }
}
