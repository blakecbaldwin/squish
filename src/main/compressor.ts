import { mkdtemp, rm, stat, rename } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { buildArgs, encoderFor, outputName, parseProgressLine, passesFor, type Encoder } from '../shared/ffargs'
import { MAX_RETRIES, formatBytes, planCompression, retryVideoBps, type Plan } from '../shared/planner'
import type { JobEvent, StartRequest, VideoInfo } from '../shared/types'
import { detectGpu, killTree, probeFile, runFfmpeg, type RunHandle } from './ffmpeg'

/** Pass 1 is faster than pass 2; weight them so the bar moves evenly. */
const PASS_WEIGHTS: Record<number, [number, number]> = { 1: [0, 1], 2: [0.35, 0.65] }

export class Compressor {
  private cancelled = false
  private current: RunHandle | null = null
  running = false
  /** Output files this app created; the only paths the renderer may reveal. */
  readonly outputs = new Set<string>()

  constructor(private emit: (e: JobEvent) => void) {}

  cancel(): void {
    this.cancelled = true
    if (this.current) killTree(this.current.child)
  }

  async run(req: StartRequest): Promise<void> {
    if (this.running) throw new Error('Already running.')
    this.running = true
    this.cancelled = false
    try {
      for (const path of req.paths) {
        if (this.cancelled) {
          this.emit({ path, status: 'cancelled', message: 'Cancelled.' })
          continue
        }
        try {
          await this.one(path, req)
        } catch (err) {
          this.emit({ path, status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
    } finally {
      this.running = false
      this.current = null
    }
  }

  private async one(path: string, req: StartRequest): Promise<void> {
    this.emit({ path, status: 'probing' })
    const info = await probeFile(path)
    const base = planCompression({ ...info, targetMB: req.targetMB, codec: req.codec })
    if (base.skip) {
      this.emit({ path, status: 'skipped', message: base.warnings[0] })
      return
    }
    if (!base.feasible) throw new Error(base.warnings[0] ?? 'Target is not achievable.')

    let encoder: Encoder = encoderFor(req.codec, req.useGpu)
    let note: string | undefined
    if (encoder === 'h264_nvenc' && !(await detectGpu()).available) {
      encoder = 'libx264'
      note = 'GPU encoder unavailable, used libx264 instead.'
    }

    const workDir = await mkdtemp(join(tmpdir(), 'squish-'))
    const partFile = join(dirname(path), `.squish-${randomUUID()}.part.mp4`)
    try {
      let videoBps = base.videoBps
      let lastBytes = 0
      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        let ok = await this.encode(path, partFile, workDir, encoder, base, videoBps, info, attempt)
        if (this.cancelled) {
          this.emit({ path, status: 'cancelled', message: 'Cancelled.' })
          return
        }
        if (!ok.success && encoder === 'h264_nvenc') {
          encoder = 'libx264'
          note = 'GPU encoding failed, fell back to libx264.'
          ok = await this.encode(path, partFile, workDir, encoder, base, videoBps, info, attempt)
          if (this.cancelled) {
            this.emit({ path, status: 'cancelled', message: 'Cancelled.' })
            return
          }
        }
        if (!ok.success) throw new Error(`ffmpeg failed: ${ok.error}`)

        lastBytes = (await stat(partFile)).size
        if (lastBytes <= base.targetBytes) {
          const finalPath = join(dirname(path), outputName(info.name, req.targetMB, (n) => existsSync(join(dirname(path), n))))
          await rename(partFile, finalPath)
          this.outputs.add(finalPath)
          this.emit({
            path,
            status: 'done',
            fraction: 1,
            outputPath: finalPath,
            outputBytes: lastBytes,
            encoder,
            message: `${formatBytes(info.sizeBytes)} to ${formatBytes(lastBytes)}.${note ? ' ' + note : ''}`
          })
          return
        }
        videoBps = retryVideoBps(videoBps, lastBytes, base.targetBytes)
        if (videoBps < 40_000) break
      }
      throw new Error(`Could not get under ${req.targetMB} MB (last attempt ${formatBytes(lastBytes)}). Try a larger target.`)
    } finally {
      // Only our own temp artifacts.
      await rm(partFile, { force: true }).catch(() => {})
      await rm(workDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  private async encode(
    input: string,
    output: string,
    workDir: string,
    encoder: Encoder,
    plan: Plan,
    videoBps: number,
    info: VideoInfo,
    attempt: number
  ): Promise<{ success: boolean; error?: string }> {
    const passes = passesFor(encoder)
    const t0 = Date.now()
    const duration = info.durationSec
    for (let pass = 1; pass <= passes; pass++) {
      const args = buildArgs({ encoder, input, output, plan, videoBps, hasAudio: info.hasAudio }, pass, info.fps)
      const [lo, span] = PASS_WEIGHTS[passes === 1 ? 1 : pass]
      const handle = runFfmpeg(args, workDir, (line) => {
        const p = parseProgressLine(line)
        if (p.timeSec === undefined) return
        const frac = Math.min(1, p.timeSec / duration)
        const overall = lo + span * frac
        const elapsed = (Date.now() - t0) / 1000
        const eta = overall > 0.02 ? Math.round((elapsed / overall) * (1 - overall)) : null
        this.emit({ path: input, status: 'encoding', fraction: overall, etaSec: eta, pass, passes, encoder, message: attempt ? `Retry ${attempt}` : undefined })
      })
      this.current = handle
      if (this.cancelled) killTree(handle.child)
      const res = await handle.done
      this.current = null
      if (this.cancelled) return { success: false, error: 'cancelled' }
      if (res.code !== 0) return { success: false, error: res.stderr.trim().split('\n').slice(-2).join(' ') || `exit ${res.code}` }
    }
    return { success: true }
  }
}
