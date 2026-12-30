import { describe, expect, it } from 'vitest'
import { planCompression } from '../src/shared/planner'
import { downloadName, encodeWithRetries, parseFfmpegInfo, sizeGuard, webArgs } from '../web/logic'

const LOG = `Input #0, mov,mp4, from 'a.mp4':
  Duration: 00:02:05.50, start: 0.000000, bitrate: 8000 kb/s
  Stream #0:0[0x1](und): Video: h264 (High), yuv420p, 1920x1080 [SAR 1:1 DAR 16:9], 7800 kb/s, 59.94 fps, 59.94 tbr
  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz, stereo, fltp, 128 kb/s`

describe('size guard', () => {
  it('warns above 1 GB and blocks above 2 GB', () => {
    expect(sizeGuard(5e8)).toBe('ok')
    expect(sizeGuard(1.5e9)).toBe('warn')
    expect(sizeGuard(2.5e9)).toBe('block')
  })
})

describe('downloadName', () => {
  it('names the file', () => {
    expect(downloadName('My Clip.mov', 10)).toBe('My Clip-squished-10MB.mp4')
    expect(downloadName('a.b.mp4', 12.5)).toBe('a.b-squished-12.5MB.mp4')
  })
})

describe('parseFfmpegInfo', () => {
  it('reads the ffmpeg -i log', () => {
    const i = parseFfmpegInfo(LOG, 'a.mp4', 1e8)
    expect(i).toMatchObject({ durationSec: 125.5, width: 1920, height: 1080, fps: 59.94, hasAudio: true })
  })
  it('applies rotation and detects no audio', () => {
    const i = parseFfmpegInfo(LOG.split('\n').slice(0, 3).join('\n') + '\n    displaymatrix: rotation of -90.00 degrees', 'a.mp4', 1)
    expect(i).toMatchObject({ width: 1080, height: 1920, hasAudio: false })
  })
  it('throws without video', () => {
    expect(() => parseFfmpegInfo('Duration: 00:00:01.00', 'a', 1)).toThrow()
  })
})

describe('webArgs', () => {
  it('drops pipe progress flags and survives without process.platform', () => {
    const plan = planCompression({ durationSec: 125, sizeBytes: 1e8, width: 1920, height: 1080, fps: 30, hasAudio: true, targetMB: 10 })
    const spec = { encoder: 'libx264' as const, input: 'in.mp4', output: 'out.mp4', plan, videoBps: plan.videoBps, hasAudio: true }
    const a = webArgs(spec, 2, 30)
    expect(a).not.toContain('-progress')
    expect(a).not.toContain('pipe:1')
    expect(a).toContain('out.mp4')
  })
})

describe('encodeWithRetries', () => {
  const plan = planCompression({ durationSec: 100, sizeBytes: 1e8, width: 1280, height: 720, fps: 30, hasAudio: true, targetMB: 10 })
  it('stops when it fits', async () => {
    const r = await encodeWithRetries(plan, async (_b, n) => (n === 0 ? 11e6 : 9e6))
    expect(r.fits).toBe(true)
    expect(r.attempts).toHaveLength(2)
    expect(r.attempts[1].videoBps).toBeLessThan(r.attempts[0].videoBps)
  })
  it('gives up after bounded retries', async () => {
    const r = await encodeWithRetries(plan, async () => 20e6)
    expect(r.fits).toBe(false)
    expect(r.attempts).toHaveLength(4)
  })
})
