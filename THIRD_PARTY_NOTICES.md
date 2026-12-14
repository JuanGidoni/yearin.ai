# Third-party notices

yearin.ai's own code is MIT (see LICENSE). The package also ships:

- **mediabunny** 1.66.5 by Vanilagy, Mozilla Public License 2.0, bundled unmodified in `dist/web/export-*.js` (loaded only when exporting a video). Source code: https://github.com/Vanilagy/mediabunny and https://www.npmjs.com/package/mediabunny/v/1.66.5. License text: https://mozilla.org/MPL/2.0/
- **@mediabunny/aac-encoder** 1.66.5 by Vanilagy, Mozilla Public License 2.0, bundled unmodified in `dist/web/mediabunny-aac-encoder-*.js` (loaded only when the browser has no AAC encoder of its own). Source code: https://github.com/Vanilagy/mediabunny/tree/main/packages/aac-encoder and https://www.npmjs.com/package/@mediabunny/aac-encoder/v/1.66.5. It contains a WebAssembly build of **FFmpeg**'s AAC encoder (libavcodec), GNU Lesser General Public License 2.1 or later; FFmpeg source: https://ffmpeg.org/download.html, license text: https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html
- **Geist Sans** and **Geist Pixel** by Vercel in collaboration with basement.studio, SIL Open Font License 1.1, subset to Latin in `dist/web/fonts/` (license: `dist/web/fonts/OFL.txt`).
- **LobeHub Icons** (`@lobehub/icons-static-svg`), MIT, Copyright (c) LobeHub. Brand marks reduced to their monochrome paths. The logos themselves are trademarks of their owners and are shown only to name each tool.
- Model prices from **LiteLLM**'s `model_prices_and_context_window.json` (MIT, Copyright (c) Berri AI), embedded at build time.
