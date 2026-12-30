import type { Codec } from './types'

/** Conservative: 1 MB = 1,000,000 bytes so output stays under the strictest limits. */
export const BYTES_PER_MB = 1_000_000
/** Aim 5% under the target to absorb container overhead and rate-control drift. */
export const SAFETY_MARGIN = 0.95
/** Below this video bitrate the picture is not worth producing. */
export const MIN_VIDEO_BPS = 40_000
/** Max retries after an over-target result. */
export const MAX_RETRIES = 3

export const PRESETS = [
  { id: 'discord', label: 'Discord', mb: 10 },
  { id: 'nitro', label: 'Discord Nitro Basic', mb: 50 },
  { id: 'email', label: 'Email', mb: 25 },
  { id: 'chatgpt', label: 'ChatGPT', mb: 500 }
] as const

/** Short-side heights tried in order (largest first). Portrait video uses its short side too. */
const LADDER = [1080, 720, 480, 360, 240]
/** Minimum bits per pixel per frame for an acceptable picture (H.264 baseline). */
const MIN_BPP = 0.04
/** H.265 gets about the same quality at roughly 70% of the bits. */
const H265_EFFICIENCY = 1.4
/** At or below this video bitrate, cap frame rate at 30. */
const FPS_CAP_BELOW_BPS = 3_000_000
const FPS_CAP = 30

export type Quality = 'excellent' | 'good' | 'fair' | 'poor' | 'very poor'

export interface PlanInput {
  durationSec: number
  sizeBytes: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
  targetMB: number
  codec?: Codec
}

export interface Plan {
  skip: boolean
  /** Hard limit in bytes. */
  targetBytes: number
  /** Bits per second we budget for the whole file. */
  totalBps: number
  audioBps: number
  mono: boolean
  videoBps: number
  width: number
  height: number
  /** Output fps. */
  fps: number
  scaled: boolean
  fpsCapped: boolean
  /** Bits per pixel per frame at the planned size. */
  bpp: number
  quality: Quality
  /** False when the target cannot be met in any useful way. */
  feasible: boolean
  warnings: string[]
}

export function targetToBytes(mb: number): number {
  return Math.floor(mb * BYTES_PER_MB)
}

/** Round down to an even number, at least 2 (yuv420p needs even dimensions). */
export function even(n: number): number {
  return Math.max(2, Math.floor(n / 2) * 2)
}

/** Audio tier from the total bitrate budget: 128k down to 64k, mono at very low budgets. */
export function pickAudio(totalBps: number, hasAudio: boolean): { bps: number; mono: boolean } {
  if (!hasAudio) return { bps: 0, mono: false }
  if (totalBps >= 800_000) return { bps: 128_000, mono: false }
  if (totalBps >= 400_000) return { bps: 96_000, mono: false }
  if (totalBps >= 200_000) return { bps: 64_000, mono: false }
  return { bps: 64_000, mono: true }
}

const ORDER: Quality[] = ['very poor', 'poor', 'fair', 'good', 'excellent']

/** Quality is the worse of bits-per-pixel and how far the picture was shrunk. */
function qualityFor(bpp: number, shortSide: number): Quality {
  const byBpp: Quality = bpp >= 0.1 ? 'excellent' : bpp >= 0.06 ? 'good' : bpp >= 0.035 ? 'fair' : bpp >= 0.02 ? 'poor' : 'very poor'
  const bySize: Quality = shortSide >= 720 ? 'excellent' : shortSide >= 480 ? 'good' : shortSide >= 360 ? 'fair' : 'poor'
  return ORDER[Math.min(ORDER.indexOf(byBpp), ORDER.indexOf(bySize))]
}

function fmtDuration(sec: number): string {
  const m = Math.round(sec / 60)
  return m >= 1 ? `${m}-minute` : `${Math.round(sec)}-second`
}

export function planCompression(input: PlanInput): Plan {
  const { durationSec, sizeBytes, targetMB } = input
  const codec = input.codec ?? 'h264'
  const targetBytes = targetToBytes(targetMB)
  const srcW = even(input.width)
  const srcH = even(input.height)
  const srcFps = input.fps > 0 ? input.fps : 30
  const warnings: string[] = []

  const base: Plan = {
    skip: false,
    targetBytes,
    totalBps: 0,
    audioBps: 0,
    mono: false,
    videoBps: 0,
    width: srcW,
    height: srcH,
    fps: srcFps,
    scaled: false,
    fpsCapped: false,
    bpp: 0,
    quality: 'very poor',
    feasible: true,
    warnings
  }

  if (sizeBytes <= targetBytes) {
    return { ...base, skip: true, warnings: ['Already under the target size. Nothing to do.'] }
  }
  if (!(durationSec > 0) || !(targetBytes > 0)) {
    return { ...base, feasible: false, warnings: ['Could not read the video duration.'] }
  }

  const totalBps = (targetBytes * 8 * SAFETY_MARGIN) / durationSec
  const audio = pickAudio(totalBps, input.hasAudio)
  const videoBps = Math.floor(totalBps - audio.bps)
  base.totalBps = Math.floor(totalBps)
  base.audioBps = audio.bps
  base.mono = audio.mono
  base.videoBps = Math.max(0, videoBps)

  if (videoBps < MIN_VIDEO_BPS) {
    return {
      ...base,
      feasible: false,
      warnings: [
        `Unrealistic: a ${fmtDuration(durationSec)} video cannot fit in ${targetMB} MB. Pick a larger target or trim the video.`
      ]
    }
  }

  // Frame rate: cap at 30 for small budgets.
  let fps = srcFps
  let fpsCapped = false
  if (srcFps > FPS_CAP + 0.5 && videoBps <= FPS_CAP_BELOW_BPS) {
    fps = FPS_CAP
    fpsCapped = true
  }

  // Resolution: largest ladder rung (never above source) that keeps enough bits per pixel.
  const eff = codec === 'h265' ? H265_EFFICIENCY : 1
  const short = Math.min(srcW, srcH)
  const rungs = [short, ...LADDER.filter((h) => h < short)]
  let w = srcW
  let h = srcH
  let bpp = 0
  for (let i = 0; i < rungs.length; i++) {
    const s = rungs[i] / short
    w = i === 0 ? srcW : even(srcW * s)
    h = i === 0 ? srcH : even(srcH * s)
    bpp = (videoBps * eff) / (w * h * fps)
    if (bpp >= MIN_BPP) break
  }

  const scaled = w !== srcW || h !== srcH
  const quality = qualityFor(bpp, Math.min(w, h))
  if (scaled) warnings.push(`Downscaled from ${srcW}x${srcH} to ${w}x${h} to keep the picture clean.`)
  if (fpsCapped) warnings.push(`Frame rate capped at ${FPS_CAP} fps.`)
  if (audio.mono) warnings.push('Audio reduced to mono to save space.')
  if (quality === 'poor' || quality === 'very poor') {
    warnings.push(
      `Tight target for this length: expect ${quality} quality. A larger target or a shorter clip will look better.`
    )
  }

  return { ...base, width: w, height: h, fps, scaled, fpsCapped, bpp, quality, warnings }
}

/**
 * New video bitrate after an attempt came out too big. Scales by the miss ratio
 * plus an extra 5% so each retry converges instead of creeping.
 */
export function retryVideoBps(prevVideoBps: number, outBytes: number, targetBytes: number): number {
  const ratio = (targetBytes * SAFETY_MARGIN) / outBytes
  return Math.floor(prevVideoBps * Math.min(ratio, 0.98) * 0.95)
}

export function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} GB`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`
  return `${Math.round(n / 1e3)} KB`
}

export function formatDuration(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const pad = (n: number): string => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`
}
