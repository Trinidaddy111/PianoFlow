# PDF to MusicXML reader

This independent browser converter is licensed under AGPL-3.0. It uses the homr TypeScript modules from https://github.com/pllopis/pdf2music/tree/6ccbbd6f0c97fb28795547093c38102d311d0f21/webapp (pllopis and contributors), based on https://github.com/liebharc/homr. Its new interface, worker and build script replace the upstream application. The upstream modules are unchanged. The original model archives by the homr contributors are distributed unchanged under CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/) from https://github.com/liebharc/homr/releases/tag/onnx_checkpoints.

With Node 22.12+ and Vite 8.4.4 installed in the parent directory, run `npm ci --omit=optional --ignore-scripts` then `node build.mjs` here. Serve ../dist/app over HTTP and visit /reader/index.html. Build inputs are pinned and checked by SHA-256. The reader source download includes the TypeScript modules in dist/homr. The build retrieves the same modules from the pinned source archive and the model archives from GitHub.

The reader also runs in a same-origin iframe. On request it sends a MusicXML File using postMessage with type reader-score, or reader-close on Escape. Only model files are cached in IndexedDB.
