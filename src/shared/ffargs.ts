import type { Codec, VideoInfo } from './types'
import type { Plan } from './planner'

export type Encoder = 'libx264' | 'libx265' | 'h264_nvenc'

export interface EncodeSpec {
  encoder: Encoder
  input: string
  /** Temp output file (finalized only after the size check). */
  output: string
  plan: Plan
  videoBps: number
  hasAudio: boolean
}

export function encoderFor(codec: Codec, gpu: boolean): Encoder {
  if (gpu && codec === 'h264') return 'h264_nvenc'
  return codec === 'h265' ? 'libx265' : 'libx264'
}

export function passesFor(encoder: Encoder): number {
  return encoder === 'h264_nvenc' ? 1 : 2
}

function filters(plan: Plan, srcFps: number): string[] {
  const f: string[] = []
  if (plan.scaled) f.push(`scale=${plan.width}:${plan.height}:flags=lanczos`)
  if (plan.fpsCapped || Math.abs(plan.fps - srcFps) > 0.01) f.push(`fps=${plan.fps}`)
  f.push('format=yuv420p')
  return f
}

/**
 * Build ffmpeg argument arrays (never a shell string). Pass logs are written
 * to the process cwd, which the caller sets to the job's own temp folder, so
 * no drive-letter colons end up inside -x265-params.
 */
export function buildArgs(spec: EncodeSpec, pass: number, srcFps: number): string[] {
  const { encoder, plan, videoBps } = spec
  const kbps = Math.max(1, Math.floor(videoBps / 1000))
  const args = ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-progress', 'pipe:1', '-nostats', '-i', spec.input]
  args.push('-map', '0:v:0', '-sn', '-dn', '-map_metadata', '-1')
  args.push('-vf', filters(plan, srcFps).join(','))

  if (encoder === 'libx264') {
    args.push('-c:v', 'libx264', '-preset', 'medium', '-b:v', `${kbps}k`, '-maxrate', `${kbps * 2}k`, '-bufsize', `${kbps * 4}k`)
    args.push('-pass', String(pass), '-passlogfile', 'x264pass')
  } else if (encoder === 'libx265') {
    args.push('-c:v', 'libx265', '-preset', 'medium', '-b:v', `${kbps}k`, '-tag:v', 'hvc1')
    args.push('-x265-params', `pass=${pass}:stats=x265pass.log:log-level=error`)
  } else {
    args.push('-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-b:v', `${kbps}k`, '-maxrate', `${Math.floor(kbps * 1.2)}k`, '-bufsize', `${kbps * 2}k`)
  }

  const last = pass === passesFor(encoder)
  if (!last) {
    args.push('-an', '-f', 'null', globalThis.process?.platform === 'win32' ? 'NUL' : '/dev/null')
    return args
  }
  if (spec.hasAudio) {
    args.push('-map', '0:a:0', '-c:a', 'aac', '-b:a', `${Math.floor(plan.audioBps / 1000)}k`)
    if (plan.mono) args.push('-ac', '1')
  } else {
    args.push('-an')
  }
  args.push('-movflags', '+faststart', '-f', 'mp4', spec.output)
  return args
}

/** Parse the "key=value" lines of ffmpeg -progress. Returns the encoded time in seconds, or null. */
export function parseProgressLine(line: string): { timeSec?: number; end?: boolean } {
  const i = line.indexOf('=')
  if (i < 0) return {}
  const key = line.slice(0, i)
  const val = line.slice(i + 1).trim()
  // out_time_ms is (confusingly) microseconds too; prefer out_time_us.
  if (key === 'out_time_us' || key === 'out_time_ms') {
    const n = Number(val)
    return Number.isFinite(n) && n >= 0 ? { timeSec: n / 1e6 } : {}
  }
  if (key === 'progress') return { end: val === 'end' }
  return {}
}

interface RawStream {
  codec_type?: string
  width?: number
  height?: number
  r_frame_rate?: string
  avg_frame_rate?: string
  duration?: string
  tags?: { rotate?: string }
  side_data_list?: Array<{ rotation?: number }>
  disposition?: { attached_pic?: number }
}

function rate(s?: string): number {
  if (!s) return 0
  const [a, b] = s.split('/').map(Number)
  if (!b) return Number.isFinite(a) ? a : 0
  return a / b
}

/** Turn ffprobe JSON into VideoInfo. Throws a readable error when there is no video. */
export function parseProbe(json: unknown, path: string, name: string, sizeBytes: number): VideoInfo {
  const j = json as { streams?: RawStream[]; format?: { duration?: string; bit_rate?: string } }
  const streams = j.streams ?? []
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  if (!v || !v.width || !v.height) throw new Error('No video stream found.')
  const rot = Math.abs(Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0)) % 180
  const swap = rot === 90
  const duration = Number(j.format?.duration ?? v.duration ?? 0)
  const fps = rate(v.avg_frame_rate) || rate(v.r_frame_rate) || 30
  const bitrate = Number(j.format?.bit_rate) || (duration > 0 ? (sizeBytes * 8) / duration : 0)
  return {
    path,
    name,
    sizeBytes,
    durationSec: Number.isFinite(duration) ? duration : 0,
    width: swap ? v.height : v.width,
    height: swap ? v.width : v.height,
    fps: Math.round(fps * 100) / 100,
    hasAudio: streams.some((s) => s.codec_type === 'audio'),
    bitrate
  }
}

/** `<name>-squished-<target>MB.mp4`, with -2, -3... when taken. `exists` is injected for tests. */
export function outputName(baseName: string, targetMB: number, exists: (candidate: string) => boolean): string {
  const stem = baseName.replace(/\.[^./\\]+$/, '')
  const t = Number.isInteger(targetMB) ? String(targetMB) : String(Number(targetMB.toFixed(2)))
  let candidate = `${stem}-squished-${t}MB.mp4`
  for (let n = 2; exists(candidate); n++) candidate = `${stem}-squished-${t}MB-${n}.mp4`
  return candidate
}
