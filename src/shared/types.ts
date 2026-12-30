export type Codec = 'h264' | 'h265'

export interface VideoInfo {
  path: string
  name: string
  sizeBytes: number
  durationSec: number
  /** Display dimensions (rotation already applied). */
  width: number
  height: number
  fps: number
  hasAudio: boolean
  /** Overall bitrate in bits per second, if known. */
  bitrate: number
}

export interface ProbeResult {
  path: string
  info?: VideoInfo
  error?: string
}

export interface GpuInfo {
  available: boolean
  /** Human-readable reason when unavailable. */
  reason: string
}

export interface Settings {
  presetId: string
  customMB: number
  codec: Codec
  useGpu: boolean
}

export interface StartRequest {
  paths: string[]
  targetMB: number
  codec: Codec
  useGpu: boolean
}

export type JobStatus = 'queued' | 'probing' | 'encoding' | 'done' | 'skipped' | 'error' | 'cancelled'

export interface JobEvent {
  path: string
  status: JobStatus
  message?: string
  /** 0..1 across all passes of this file. */
  fraction?: number
  etaSec?: number | null
  pass?: number
  passes?: number
  outputPath?: string
  outputBytes?: number
  /** Encoder actually used, e.g. libx264. */
  encoder?: string
}

export interface SquishApi {
  pickFiles(): Promise<string[]>
  pathForFile(file: File): string
  probe(paths: string[]): Promise<ProbeResult[]>
  gpu(): Promise<GpuInfo>
  getSettings(): Promise<Settings>
  saveSettings(s: Settings): Promise<void>
  start(req: StartRequest): Promise<void>
  cancel(): Promise<void>
  openFolder(path: string): Promise<void>
  openLicenses(): Promise<void>
  onEvent(cb: (e: JobEvent) => void): () => void
}
