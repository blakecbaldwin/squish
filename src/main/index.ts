import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, join, dirname } from 'node:path'
import { Compressor } from './compressor'
import { detectGpu, probeFile } from './ffmpeg'
import type { Codec, JobEvent, ProbeResult, Settings, StartRequest } from '../shared/types'

let win: BrowserWindow | null = null
const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')
const DEFAULTS: Settings = { presetId: 'discord', customMB: 100, codec: 'h264', useGpu: false }
const MAX_PATHS = 500

const compressor = new Compressor((e: JobEvent) => win?.webContents.send('squish:event', e))

function validPaths(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > MAX_PATHS) throw new Error('Invalid file list.')
  for (const p of v) if (typeof p !== 'string' || !isAbsolute(p) || p.includes('\0')) throw new Error('Invalid file path.')
  return v as string[]
}

function validMB(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 1 || v > 100_000) throw new Error('Target must be between 1 and 100000 MB.')
  return v
}

function validCodec(v: unknown): Codec {
  if (v !== 'h264' && v !== 'h265') throw new Error('Invalid codec.')
  return v
}

function validSettings(v: unknown): Settings {
  const s = v as Partial<Settings>
  if (!s || typeof s !== 'object') throw new Error('Invalid settings.')
  if (typeof s.presetId !== 'string' || s.presetId.length > 20) throw new Error('Invalid settings.')
  return { presetId: s.presetId, customMB: validMB(s.customMB), codec: validCodec(s.codec), useGpu: s.useGpu === true }
}

/** Only our own window may call the API. */
function trusted(e: IpcMainInvokeEvent): void {
  if (!win || e.sender !== win.webContents) throw new Error('Untrusted sender.')
}

function registerIpc(): void {
  ipcMain.handle('squish:pick', async (e): Promise<string[]> => {
    trusted(e)
    const r = await dialog.showOpenDialog(win!, {
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'mts'] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    return r.canceled ? [] : r.filePaths
  })

  ipcMain.handle('squish:probe', async (e, paths: unknown): Promise<ProbeResult[]> => {
    trusted(e)
    const list = validPaths(paths)
    const out: ProbeResult[] = []
    for (const path of list) {
      try {
        out.push({ path, info: await probeFile(path) })
      } catch (err) {
        out.push({ path, error: err instanceof Error ? err.message : 'Could not read file.' })
      }
    }
    return out
  })

  ipcMain.handle('squish:gpu', (e) => (trusted(e), detectGpu()))

  ipcMain.handle('squish:getSettings', async (e): Promise<Settings> => {
    trusted(e)
    try {
      return validSettings(JSON.parse(await readFile(settingsFile(), 'utf8')))
    } catch {
      return DEFAULTS
    }
  })

  ipcMain.handle('squish:saveSettings', async (e, s: unknown) => {
    trusted(e)
    await writeFile(settingsFile(), JSON.stringify(validSettings(s)))
  })

  ipcMain.handle('squish:start', (e, req: unknown) => {
    trusted(e)
    const r = req as Partial<StartRequest>
    const clean: StartRequest = {
      paths: validPaths(r?.paths),
      targetMB: validMB(r?.targetMB),
      codec: validCodec(r?.codec),
      useGpu: r?.useGpu === true
    }
    // Fire and forget: progress arrives through events.
    void compressor.run(clean)
  })

  ipcMain.handle('squish:cancel', (e) => (trusted(e), compressor.cancel()))

  ipcMain.handle('squish:openLicenses', async (e): Promise<void> => {
    trusted(e)
    const dir = app.isPackaged ? process.resourcesPath : app.getAppPath()
    const error = await shell.openPath(join(dir, 'THIRD_PARTY_NOTICES.md'))
    if (error) await shell.openExternal('https://github.com/blakecbaldwin/squish/blob/main/THIRD_PARTY_NOTICES.md')
  })

  ipcMain.handle('squish:openFolder', (e, path: unknown) => {
    trusted(e)
    if (typeof path !== 'string' || !compressor.outputs.has(path)) throw new Error('Unknown file.')
    shell.showItemInFolder(path)
    return dirname(path)
  })
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 900,
    height: 720,
    minWidth: 640,
    minHeight: 520,
    backgroundColor: '#ffffff',
    title: 'Squish',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (ev) => ev.preventDefault())
  if (process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) app.quit()
else {
  app.whenReady().then(() => {
    registerIpc()
    createWindow()
    app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
  })
  app.on('before-quit', () => compressor.cancel())
  app.on('window-all-closed', () => app.quit())
}
