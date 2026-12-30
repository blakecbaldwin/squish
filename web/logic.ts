import { buildArgs, outputName, type EncodeSpec } from '../src/shared/ffargs'
import { MAX_RETRIES, retryVideoBps, type Plan } from '../src/shared/planner'
import type { VideoInfo } from '../src/shared/types'

export const DESKTOP_URL = 'https://github.com/blakecbaldwin/squish/releases/latest/download/Squish-Setup.exe'
export const WARN_BYTES = 1e9
export const BLOCK_BYTES = 2e9

export type SizeGuard = 'ok' | 'warn' | 'block'

/** Browser memory is limited: warn above ~1 GB, refuse above ~2 GB. */
export function sizeGuard(bytes: number): SizeGuard {
  return bytes > BLOCK_BYTES ? 'block' : bytes > WARN_BYTES ? 'warn' : 'ok'
}

/** `<name>-squished-<N>MB.mp4` */
export function downloadName(fileName: string, targetMB: number): string {
  return outputName(fileName, targetMB, () => false)
}

/** Read duration, size, fps and audio from the text `ffmpeg -i` prints (no ffprobe in wasm). */
export function parseFfmpegInfo(log: string, name: string, sizeBytes: number): VideoInfo {
  const video = log.split('\n').find((l) => /Stream #.*Video:/.test(l) && !/attached pic/.test(l))
  const size = video?.match(/,\s*(\d{2,5})x(\d{2,5})[\s,[]/)
  if (!video || !size) throw new Error('No video stream found.')
  const d = log.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
  const durationSec = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0
  const fps = Number(video.match(/([\d.]+)\s*fps/)?.[1] ?? video.match(/([\d.]+)\s*tbr/)?.[1]) || 30
  const rot = Math.abs(Number(log.match(/rotation of (-?[\d.]+) degrees/)?.[1] ?? 0)) % 180
  const w = Number(size[1])
  const h = Number(size[2])
  return {
    path: name,
    name,
    sizeBytes,
    durationSec,
    width: rot === 90 ? h : w,
    height: rot === 90 ? w : h,
    fps,
    hasAudio: /Stream #.*Audio:/.test(log),
    bitrate: durationSec > 0 ? (sizeBytes * 8) / durationSec : 0
  }
}

/** Desktop args minus the pipe progress flags: ffmpeg.wasm reports progress through events. */
export function webArgs(spec: EncodeSpec, pass: number, srcFps: number): string[] {
  const a = buildArgs(spec, pass, srcFps)
  const out: string[] = []
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '-progress') i++
    else if (a[i] !== '-nostats') out.push(a[i])
  }
  return out
}

export interface Attempt {
  videoBps: number
  bytes: number
}

/**
 * Encode, check the size, retry at a lower bitrate while over the target (at most MAX_RETRIES retries).
 * `encode` returns the output size in bytes. Returns the last attempt and whether it fits.
 */
export async function encodeWithRetries(
  plan: Plan,
  encode: (videoBps: number, attempt: number) => Promise<number>
): Promise<{ attempts: Attempt[]; fits: boolean }> {
  const attempts: Attempt[] = []
  let videoBps = plan.videoBps
  for (let n = 0; n <= MAX_RETRIES; n++) {
    const bytes = await encode(videoBps, n)
    attempts.push({ videoBps, bytes })
    if (bytes <= plan.targetBytes) return { attempts, fits: true }
    videoBps = retryVideoBps(videoBps, bytes, plan.targetBytes)
  }
  return { attempts, fits: false }
}
