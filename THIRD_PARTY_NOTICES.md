`# Third-party notices
`
`Squish's own code is copyright (c) 2026 Blake Baldwin and is licensed under the MIT License (see [LICENSE](LICENSE)). Squish includes the third-party software described below, which is provided under its own licenses.
`
`## FFmpeg and FFprobe
`
`FFmpeg is copyright (c) the FFmpeg developers. The Windows desktop app bundles two unmodified Windows x64 programs: `ffmpeg.exe`, which compresses video, and `ffprobe.exe`, which reads video information. Squish launches each one as a separate process and does not link to FFmpeg's libraries. Both are installed in `resources/app.asar.unpacked/node_modules/`.
`
`Both binaries are distributed under the GNU General Public License, version 3 or (at your option) any later version. The full license text is in [licenses/GPL-3.0.txt](licenses/GPL-3.0.txt). They are provided WITHOUT ANY WARRANTY. Each binary statically includes additional libraries, which remain under their respective licenses; the original build readmes listed below name those libraries.
`
`### ffmpeg.exe
`
`- **Version:** FFmpeg 6.1.1 (`6.1.1-essentials_build-www.gyan.dev`), Windows x64 static build
`- **License:** GPL-3.0-or-later
`- **Build provider:** [gyan.dev FFmpeg builds](https://www.gyan.dev/ffmpeg/builds/), [6.1.1 release](https://github.com/GyanD/codexffmpeg/releases/tag/6.1.1) (`ffmpeg-6.1.1-essentials_build.7z`)
`- **Distributed through:** [ffmpeg-static 5.3.0](https://github.com/eugeneware/ffmpeg-static/tree/b6.1.1) (GPL-3.0-or-later), [b6.1.1 release](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)
`- **Corresponding FFmpeg source:** <https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz>, also [FFmpeg commit e38092ef93](https://github.com/FFmpeg/FFmpeg/commit/e38092ef93)
`- **Build information and scripts:** [original provider build readme](licenses/ffmpeg-6.1.1-gyan-README.txt), which lists the enabled features and the versions of the included libraries ([upstream copy](https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/win32-x64.README)); [ffmpeg-static download script](https://github.com/eugeneware/ffmpeg-static/blob/b6.1.1/download-binaries/index.sh), which retrieves this prebuilt binary. Run `ffmpeg -hide_banner -buildconf` to see its configure options. The provider's own compilation scripts were not found.
`
`### ffprobe.exe
`
`- **Version:** FFmpeg 4.0.2 (`ffmpeg-4.0.2-win64-static`), Windows x64 static build
`- **License:** GPL-3.0-or-later. Zeranoe build copyright (C) 2018 Kyle Schwarz.
`- **Build provider:** Zeranoe, formerly <http://ffmpeg.zeranoe.com/builds/win64/static/> (no longer online). An archived copy is [ffmpeg-4.0.2-win64-static.zip](https://webradio.hinekure.net/ffmpeg/ffmpeg.zeranoe.com/builds/win64/static/ffmpeg-4.0.2-win64-static.zip).
`- **Distributed through:** [ffprobe-static 3.1.0](https://www.npmjs.com/package/ffprobe-static/v/3.1.0). The npm wrapper is MIT-licensed ([license](licenses/ffprobe-static-MIT.txt)); that license does not apply to the `ffprobe.exe` binary.
`- **Corresponding FFmpeg source:** <https://ffmpeg.org/releases/ffmpeg-4.0.2.tar.xz>
`- **Build information and scripts:** [original provider build readme](licenses/ffprobe-4.0.2-zeranoe-README.txt), which lists the configure options and the versions of the included libraries. Run `ffprobe -hide_banner -buildconf` to see its configure options. Zeranoe's own compilation scripts were not found.
`
`## Browser version: ffmpeg.wasm
`
`The browser version serves these ffmpeg.wasm components from its own website. The source links are the exact upstream commits recorded in the packages' npm build provenance.
`
`| Component | Version | License | Corresponding source |
`| --- | --- | --- | --- |
`| @ffmpeg/ffmpeg | 0.13.0 | [MIT](licenses/ffmpeg-wasm-MIT.txt) | [Source](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/60210d087f9848852e923d49c18027ff18896da2/packages/ffmpeg) |
`| @ffmpeg/util | 0.13.0 | [MIT](licenses/ffmpeg-wasm-MIT.txt) | [Source](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/3146581ad86e22caa3e2d689a90fc8886edc5125/packages/util) |
`| @ffmpeg/core | 0.13.0 | [GPL-2.0-or-later](licenses/GPL-2.0.txt) | [Source](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/3146581ad86e22caa3e2d689a90fc8886edc5125/packages/core) |
`| @ffmpeg/core-mt | 0.13.0 | [GPL-2.0-or-later](licenses/GPL-2.0.txt) | [Source](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/60210d087f9848852e923d49c18027ff18896da2/packages/core-mt) |
`
`The single-threaded core (`@ffmpeg/core`) and the multithreaded core (`@ffmpeg/core-mt`) are builds of **FFmpeg 9.0.2**, licensed under the GNU General Public License, version 2 or (at your option) any later version, and provided WITHOUT ANY WARRANTY. The full text is in [licenses/GPL-2.0.txt](licenses/GPL-2.0.txt); [GPL-3.0](licenses/GPL-3.0.txt), [LGPL-2.1](licenses/LGPL-2.1.txt) and [LGPL-3.0](licenses/LGPL-3.0.txt) are also provided.
`
`- **Corresponding FFmpeg source:** [FFmpeg 9.0.2 at 946fcce](https://github.com/FFmpeg/FFmpeg/tree/946fcce07b6dcd0331c8cc609192aeff5e1924f8)
`- **Patches and build scripts:** [ffmpeg.wasm at 3146581](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/3146581ad86e22caa3e2d689a90fc8886edc5125), including its [Dockerfile](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/3146581ad86e22caa3e2d689a90fc8886edc5125/Dockerfile), which pins the source of each included library.
`- **Included libraries:** [licenses and source links](licenses/ffmpeg-wasm-libraries.txt).
`
`The WebAssembly files are split into parts for hosting and rejoined by the browser without changing their contents. Copies of the license texts are served by the website from `web/public/licenses/`, together with its license page.
`
`## Source code offer
`
`On request, Blake Baldwin will provide the complete corresponding source for the bundled FFmpeg binaries and the browser version's FFmpeg WebAssembly cores for at least three years; open an issue on the repo. Requests can be made at <https://github.com/blakecbaldwin/squish/issues>.
`
`## Electron and Chromium
`
`The desktop app is built with Electron, which includes Chromium, Node.js and other open-source components. Their licenses ship with the app in the application folder (next to `Squish.exe`, one level above the `resources` folder):
`
`- `LICENSE.electron.txt`
`- `LICENSES.chromium.html`
`
`Electron source: <https://github.com/electron/electron>
