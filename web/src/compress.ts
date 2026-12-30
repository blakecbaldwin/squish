import { FFmpeg, FFFSType } from '@ffmpeg/ffmpeg'
import type { Plan } from '../../src/shared/planner'
import type { EncodeSpec } from '../../src/shared/ffargs'
import type { VideoInfo } from '../../src/shared/types'
import { encodeWithRetries, parseFfmpegInfo, webArgs } from '../logic'

const base = (): string => `${import.meta.env.BASE_URL}ffmpeg/${globalThis.crossOriginIsolated ? 'mt' : 'st'}/`
let wasmUrl: Promise<string> | undefined

/** Fetch the self-hosted wasm parts and join them into one same-origin blob. */
function loadWasm(): Promise<string> {
  wasmUrl ??= (async () => {
    const { parts } = await (await fetch(base() + 'wasm-parts.json')).json()
    const bufs = await Promise.all(
      Array.from({ length: parts }, async (_, i) => (await fetch(`${base()}ffmpeg-core.wasm.part${i}`)).arrayBuffer())
    )
    return URL.createObjectURL(new Blob(bufs, { type: 'application/wasm' }))
  })().catch((e) => {
    wasmUrl = undefined
    throw e
  })
  return wasmUrl
}

async function start(file: File, logs?: string[], signal?: AbortSignal): Promise<FFmpeg> {
  const ff = new FFmpeg()
  signal?.addEventListener('abort', () => ff.terminate()) // also stops a load in progress
  if (logs) ff.on('log', (e) => logs.push(e.message))
  await ff.load({ coreURL: base() + 'ffmpeg-core.js', wasmURL: await loadWasm() })
  await ff.createDir('/in')
  // WORKERFS reads the file lazily, so a big video is not copied into wasm memory.
  await ff.mount(FFFSType.WORKERFS, { files: [file] }, '/in')
  return ff
}

export async function probe(file: File): Promise<VideoInfo> {
  const logs: string[] = []
  const ff = await start(file, logs)
  try {
    await ff.exec(['-hide_banner', '-i', `/in/${file.name}`], 30_000) // exits non-zero (no output): we only want the log
  } finally {
    ff.terminate()
  }
  return parseFfmpegInfo(logs.join('\n'), file.name, file.size)
}

export interface Progress {
  /** 0..1 over the current attempt (both passes). */
  fraction: number
  attempt: number
}

export interface Result {
  blob?: Blob
  plan: Plan
  /** True when the final size is within the target. */
  fits: boolean
  bytes: number
}

export async function compress(
  file: File,
  info: VideoInfo,
  plan: Plan,
  onProgress: (p: Progress) => void,
  signal: AbortSignal
): Promise<Result> {
  const ff = await start(file, undefined, signal)
  try {
    let pass = 0
    let lastOut: Uint8Array | undefined
    let attemptNo = 0
    ff.on('progress', (e) => onProgress({ fraction: Math.min(1, (pass + Math.max(0, Math.min(1, e.progress))) / 2), attempt: attemptNo }))
    const { attempts, fits } = await encodeWithRetries(plan, async (videoBps, n) => {
      attemptNo = n
      const spec: EncodeSpec = { encoder: 'libx264', input: `/in/${file.name}`, output: 'out.mp4', plan, videoBps, hasAudio: info.hasAudio }
      for (pass = 1; pass <= 2; pass++) {
        const code = await ff.exec(webArgs(spec, pass, info.fps))
        if (code !== 0) throw new Error('ffmpeg failed. This video may use a format the browser version cannot read.')
      }
      const data = (await ff.readFile('out.mp4')) as Uint8Array
      await ff.deleteFile('out.mp4')
      lastOut = data
      return data.byteLength
    })
    const bytes = attempts[attempts.length - 1].bytes
    return { blob: new Blob([lastOut as BlobPart], { type: 'video/mp4' }), plan, fits, bytes }
  } finally {
    ff.terminate()
  }
}

