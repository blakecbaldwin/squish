import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'
import { parseProbe } from '../shared/ffargs'
import type { GpuInfo, VideoInfo } from '../shared/types'

/** In a packaged app the binaries live in app.asar.unpacked, not inside the asar. */
function unpacked(p: string): string {
  return p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')
}

export const FFMPEG = unpacked(ffmpegStatic as string)
export const FFPROBE = unpacked(ffprobeStatic.path)

export async function probeFile(path: string): Promise<VideoInfo> {
  const st = await stat(path)
  if (!st.isFile()) throw new Error('Not a file.')
  const json = await new Promise<unknown>((resolve, reject) => {
    execFile(
      FFPROBE,
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
      { windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return reject(new Error('Could not read this file as a video.'))
        try {
          resolve(JSON.parse(stdout))
        } catch {
          reject(new Error('Could not read this file as a video.'))
        }
      }
    )
  })
  return parseProbe(json, path, basename(path), st.size)
}

/** Kill a process and all its children. taskkill /T on Windows, process group elsewhere. */
export function killTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill())
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
  }
}

export interface RunHandle {
  child: ChildProcess
  done: Promise<{ code: number | null; stderr: string }>
}

/** Spawn ffmpeg with an argument array (no shell). onLine receives stdout lines (-progress output). */
export function runFfmpeg(args: string[], cwd: string, onLine?: (line: string) => void): RunHandle {
  const child = spawn(FFMPEG, args, {
    cwd,
    shell: false,
    windowsHide: true,
    detached: process.platform !== 'win32', // own process group so we can kill the tree
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let stderr = ''
  let buf = ''
  child.stdout?.on('data', (d: Buffer) => {
    buf += d.toString('utf8')
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      onLine?.(buf.slice(0, i).trim())
      buf = buf.slice(i + 1)
    }
  })
  child.stderr?.on('data', (d: Buffer) => {
    stderr = (stderr + d.toString('utf8')).slice(-4000)
  })
  const done = new Promise<{ code: number | null; stderr: string }>((resolve) => {
    child.on('error', (e) => resolve({ code: -1, stderr: String(e) }))
    child.on('close', (code) => resolve({ code, stderr }))
  })
  return { child, done }
}

let gpuCache: Promise<GpuInfo> | null = null

/** Detect NVENC by actually encoding a tiny clip. Success means an NVIDIA GPU and driver work. */
export function detectGpu(): Promise<GpuInfo> {
  gpuCache ??= new Promise<GpuInfo>((resolve) => {
    execFile(
      FFMPEG,
      ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=256x256:d=0.2', '-c:v', 'h264_nvenc', '-f', 'null', '-'],
      { windowsHide: true, timeout: 20000 },
      (err) => resolve(err ? { available: false, reason: 'No working NVIDIA encoder found.' } : { available: true, reason: 'NVIDIA NVENC works.' })
    )
  })
  return gpuCache
}
