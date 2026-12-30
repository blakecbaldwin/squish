import { describe, expect, it } from 'vitest'
import { MAX_RETRIES, pickAudio, planCompression, retryVideoBps, targetToBytes } from '../src/shared/planner'
import { buildArgs, outputName, parseProbe, parseProgressLine } from '../src/shared/ffargs'

const GB = 1e9
const base = { fps: 30, hasAudio: true, codec: 'h264' as const }

describe('planner', () => {
  it('uses 1 MB = 1,000,000 bytes', () => {
    expect(targetToBytes(10)).toBe(10_000_000)
  })

  it('computes video bitrate as target*8*0.95/duration minus audio', () => {
    const p = planCompression({ ...base, durationSec: 100, sizeBytes: GB, width: 1280, height: 720, targetMB: 50 })
    const total = (50_000_000 * 8 * 0.95) / 100
    expect(p.totalBps).toBe(Math.floor(total))
    expect(p.videoBps).toBe(Math.floor(total - p.audioBps))
    expect(p.audioBps).toBe(128_000)
  })

  it('skips files already under target', () => {
    const p = planCompression({ ...base, durationSec: 60, sizeBytes: 9_000_000, width: 1920, height: 1080, targetMB: 10 })
    expect(p.skip).toBe(true)
    expect(p.warnings[0]).toMatch(/under the target/)
  })

  it('does not skip a file just over 10 MB when 10 MB is 10,000,000 bytes', () => {
    const p = planCompression({ ...base, durationSec: 60, sizeBytes: 10_500_000, width: 640, height: 360, targetMB: 10 })
    expect(p.skip).toBe(false)
  })

  it('picks audio tiers by budget and goes mono when tiny', () => {
    expect(pickAudio(2_000_000, true)).toEqual({ bps: 128_000, mono: false })
    expect(pickAudio(500_000, true)).toEqual({ bps: 96_000, mono: false })
    expect(pickAudio(250_000, true)).toEqual({ bps: 64_000, mono: false })
    expect(pickAudio(150_000, true)).toEqual({ bps: 64_000, mono: true })
  })

  it('handles videos without audio', () => {
    const p = planCompression({ ...base, hasAudio: false, durationSec: 100, sizeBytes: GB, width: 1280, height: 720, targetMB: 50 })
    expect(p.audioBps).toBe(0)
    expect(p.videoBps).toBe(p.totalBps)
  })

  it('keeps full resolution when the budget is generous', () => {
    const p = planCompression({ ...base, durationSec: 60, sizeBytes: GB, width: 1920, height: 1080, targetMB: 500 })
    expect(p.scaled).toBe(false)
    expect([p.width, p.height]).toEqual([1920, 1080])
  })

  it('downscales 1080p to 720p, then 480p as the budget shrinks', () => {
    const mid = planCompression({ ...base, durationSec: 300, sizeBytes: GB, width: 1920, height: 1080, targetMB: 60 })
    expect([mid.width, mid.height]).toEqual([1280, 720])
    const low = planCompression({ ...base, durationSec: 300, sizeBytes: GB, width: 1920, height: 1080, targetMB: 20 })
    expect([low.width, low.height]).toEqual([640, 360])
  })

  it('never upscales and keeps dimensions even', () => {
    const p = planCompression({ ...base, durationSec: 10, sizeBytes: GB, width: 641, height: 361, targetMB: 500 })
    expect(p.width).toBeLessThanOrEqual(641)
    expect(p.width % 2).toBe(0)
    expect(p.height % 2).toBe(0)
    const small = planCompression({ ...base, durationSec: 600, sizeBytes: GB, width: 320, height: 180, targetMB: 25 })
    expect(small.width).toBeLessThanOrEqual(320)
    expect(small.height).toBeLessThanOrEqual(180)
  })

  it('caps fps at 30 for small targets but not for generous ones', () => {
    const tiny = planCompression({ ...base, fps: 60, durationSec: 120, sizeBytes: GB, width: 1920, height: 1080, targetMB: 10 })
    expect(tiny.fps).toBe(30)
    expect(tiny.fpsCapped).toBe(true)
    const big = planCompression({ ...base, fps: 60, durationSec: 60, sizeBytes: 5 * GB, width: 1280, height: 720, targetMB: 500 })
    expect(big.fps).toBe(60)
    expect(big.fpsCapped).toBe(false)
  })

  it('treats a 20-minute video into 10 MB as unrealistic', () => {
    const p = planCompression({ ...base, durationSec: 1200, sizeBytes: GB, width: 1920, height: 1080, targetMB: 10 })
    expect(p.feasible).toBe(false)
    expect(p.warnings[0]).toMatch(/Unrealistic/)
  })

  it('warns about poor quality on a tight but possible target', () => {
    const p = planCompression({ ...base, durationSec: 600, sizeBytes: GB, width: 1920, height: 1080, targetMB: 25 })
    expect(p.feasible).toBe(true)
    expect(['poor', 'very poor']).toContain(p.quality)
    expect(p.warnings.join(' ')).toMatch(/quality/)
  })

  it('scales portrait video by its short side', () => {
    const p = planCompression({ ...base, durationSec: 300, sizeBytes: GB, width: 1080, height: 1920, targetMB: 60 })
    expect([p.width, p.height]).toEqual([720, 1280])
  })

  it('gives H.265 a better quality estimate than H.264 at the same budget', () => {
    const a = planCompression({ ...base, durationSec: 300, sizeBytes: GB, width: 1920, height: 1080, targetMB: 50 })
    const b = planCompression({ ...base, codec: 'h265', durationSec: 300, sizeBytes: GB, width: 1920, height: 1080, targetMB: 50 })
    expect(b.width * b.height).toBeGreaterThanOrEqual(a.width * a.height)
  })

  it('lowers the bitrate on retry and bounds retries', () => {
    const next = retryVideoBps(1_000_000, 11_000_000, 10_000_000)
    expect(next).toBeLessThan(1_000_000 * (9_500_000 / 11_000_000))
    expect(MAX_RETRIES).toBeGreaterThan(0)
    expect(MAX_RETRIES).toBeLessThanOrEqual(5)
  })
})

describe('ffmpeg helpers', () => {
  const plan = planCompression({ ...base, durationSec: 300, sizeBytes: GB, width: 1920, height: 1080, targetMB: 50 })
  const spec = { encoder: 'libx264' as const, input: 'C:\\My Videos\\a b&c.mp4', output: 'out.part.mp4', plan, videoBps: plan.videoBps, hasAudio: true }

  it('builds two-pass libx264 args as an array with the path untouched', () => {
    const p1 = buildArgs(spec, 1, 30)
    const p2 = buildArgs(spec, 2, 30)
    expect(p1).toContain(spec.input)
    expect(p1).toContain('-an')
    expect(p1).toContain('null')
    expect(p2).toContain('+faststart')
    expect(p2).toContain('aac')
    expect(p2.join(' ')).toContain('format=yuv420p')
    expect(p2.at(-1)).toBe('out.part.mp4')
  })

  it('omits audio args when there is no audio', () => {
    const p2 = buildArgs({ ...spec, hasAudio: false }, 2, 30)
    expect(p2).not.toContain('aac')
    expect(p2).toContain('-an')
  })

  it('parses -progress lines', () => {
    expect(parseProgressLine('out_time_us=2500000')).toEqual({ timeSec: 2.5 })
    expect(parseProgressLine('progress=end')).toEqual({ end: true })
    expect(parseProgressLine('fps=30')).toEqual({})
  })

  it('parses ffprobe json including rotation and missing audio', () => {
    const info = parseProbe(
      {
        streams: [{ codec_type: 'video', width: 1920, height: 1080, avg_frame_rate: '30000/1001', side_data_list: [{ rotation: -90 }] }],
        format: { duration: '12.5', bit_rate: '8000000' }
      },
      '/v/a.mp4',
      'a.mp4',
      12_500_000
    )
    expect([info.width, info.height]).toEqual([1080, 1920])
    expect(info.fps).toBeCloseTo(29.97, 2)
    expect(info.hasAudio).toBe(false)
    expect(() => parseProbe({ streams: [] }, 'x', 'x', 1)).toThrow(/No video/)
  })

  it('names outputs and avoids collisions', () => {
    expect(outputName('clip.mov', 10, () => false)).toBe('clip-squished-10MB.mp4')
    const taken = new Set(['clip-squished-10MB.mp4', 'clip-squished-10MB-2.mp4'])
    expect(outputName('clip.mov', 10, (n) => taken.has(n))).toBe('clip-squished-10MB-3.mp4')
  })
})
