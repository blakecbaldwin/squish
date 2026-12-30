`# Squish
`
`## Download for Windows
`
`### [⬇ Download Squish for Windows](https://github.com/blakecbaldwin/squish/releases/latest/download/Squish-Setup.exe)
`
`Prefer no install? Get the [portable version](https://github.com/blakecbaldwin/squish/releases/latest/download/Squish-Portable.exe) instead. It runs straight from the file you download.
`
`Or try it in your browser: https://squish-web.<subdomain>.workers.dev (TODO: replace after deploy). Your video never leaves your computer.
`
`1. Download the installer above and open it. Pick a folder if you like, then finish the install.
`2. If Windows says "Windows protected your PC", click **More info**, then **Run anyway**. This happens because the app isn't code-signed.
`3. Open Squish, drop in a video, pick a size, and click start. The smaller copy is saved next to your original.
`
`![Squish with three videos queued and the planned output for each](docs/screenshots/desktop-ready.png)
`
`Windows desktop app that shrinks a video to fit under an upload limit (Discord, email, ChatGPT and more). Drop a file, pick a size, get `<name>-squished-<size>MB.mp4` next to the original. The original is never touched.
`
`Stack: Electron, TypeScript, Vite (electron-vite). ffmpeg and ffprobe are bundled via `ffmpeg-static` and `ffprobe-static`, so nothing else needs installing.
`
`## Screenshots
`
`**Start:** drop videos into the window and pick a target size.
`
`![Squish empty drop zone and target size presets](docs/screenshots/empty.png)
`
`**Compress:** follow the progress of the current video and open the folder when a file is done.
`
`![Squish compressing a video, with one file completed](docs/screenshots/desktop-progress.png)
`
`## Use it
`
`- Drop one or more videos on the window, or click the drop zone to pick files.
`- Each file shows name, duration, resolution and size, plus the planned output (resolution, fps, bitrate, quality) and any warnings (for example, a 20-minute video into 10 MB).
`- Presets: Discord 10 MB, Discord Nitro Basic 50 MB, Email 25 MB, ChatGPT 500 MB, or a custom size. The last choice is remembered.
`- Files run one at a time. You get a progress bar with ETA (both passes), Cancel, and Open folder when done.
`- Files already under the target are skipped.
`
`## How it sizes the video
`
`- 1 MB = 1,000,000 bytes (strictest limits).
`- Video bitrate = (target bytes x 8 x 0.95 / duration) minus audio bitrate.
`- Audio: 128k, 96k, or 64k by budget; mono at very low budgets; none if the source has no audio.
`- Downscales by short side (1080, 720, 480, 360, 240) when bits per pixel drop below 0.04. Never upscales. Even dimensions. Fps capped at 30 for small budgets.
`- Two-pass libx264 by default. libx265 optional. If an NVIDIA GPU is detected (a real test encode succeeds), an optional h264_nvenc mode appears. If it fails mid-run, Squish falls back to libx264 and says so.
`- After encoding the size is checked. If still over, it retries at a lower bitrate (max 3 retries), then reports a clear error.
`- Output is MP4, H.264 + AAC, yuv420p, +faststart. It is written to a hidden temp file next to the source and renamed only after the size check passes. Name collisions get `-2`, `-3`.
`
`## Develop
`
````
`npm install
`npm run dev        # run the app with hot reload
`npm test           # planner and ffmpeg-argument unit tests
`npm run typecheck
`npm run build      # compile to out/
`npm run dist       # build + Windows NSIS installer and portable .exe into release/
````
`
``npm run dist` is meant for Windows (it needs the Windows ffmpeg binary that `ffmpeg-static` downloads on install). The app itself runs on macOS and Linux with `npm run dev`.
`
`To regenerate the screenshots (the real UI with a mocked API), run:
`
````
`npm run build
`npm i --no-save playwright
`npx playwright install chromium-headless-shell
`node docs/capture-screenshots.mjs
````
`
`The images are written to `docs/screenshots/`.
`
`## Release (Windows installer and portable exe)
`
`The release workflow lives in `docs/workflows/release.yml` because hub tasks cannot write `.github/workflows/`. Enable it:
`
````
`mkdir -p .github/workflows
`cp docs/workflows/release.yml .github/workflows/release.yml
`git add .github/workflows/release.yml && git commit -m "Add release workflow" && git push
````
`
`It runs on `windows-latest` for tags matching `v*` and for manual runs (Actions > Release > Run workflow, optional tag). It uploads both `.exe` files as workflow artifacts and as GitHub Release assets. A manual run without a tag uses `v<package.json version>`.
`
````
`git tag v0.1.0 && git push origin v0.1.0
````
`
`## Windows SmartScreen
`
`Builds are unsigned (no paid certificate). On first run Windows shows "Windows protected your PC". Click **More info**, then **Run anyway**.
`
`## Security
`
``contextIsolation` on, `nodeIntegration` off, renderer sandboxed, strict CSP. The preload exposes a small API; the main process validates every argument. ffmpeg is spawned with argument arrays and no shell. Cancel kills the whole ffmpeg process tree (`taskkill /T /F` on Windows, process group elsewhere) and removes only Squish's own temp files.
`
`## Layout
`
````
`src/shared/   planner, ffmpeg args, probe parsing (pure, unit tested)
`src/main/     Electron main: ffmpeg paths, queue, IPC
`src/preload/  narrow contextBridge API
`src/renderer/ UI (plain TypeScript)
`tests/        vitest
````
`
`## License
`
`Squish is released under the [MIT License](LICENSE). The bundled FFmpeg (ffmpeg and ffprobe) is licensed under the GNU General Public License (GPL); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for license texts and source code.
`
`The browser version uses @ffmpeg/ffmpeg 0.13.0 and @ffmpeg/util 0.13.0 (MIT), and @ffmpeg/core 0.13.0 and @ffmpeg/core-mt 0.13.0 (GPL-2.0-or-later, FFmpeg 9.0.2). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md#browser-version-ffmpegwasm) for their source code and the [GPLv2](licenses/GPL-2.0.txt), [GPLv3](licenses/GPL-3.0.txt) and [MIT](licenses/ffmpeg-wasm-MIT.txt) license texts. The website also serves these on its `/licenses/` page.
`
`Squish isn't affiliated with Discord or OpenAI; preset names just describe their upload limits.
