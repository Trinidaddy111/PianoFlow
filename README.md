# PianoFlow

Practice piano scores locally. The React app and standalone HTML use the same TypeScript player, browser synthesizer and SVG grand staff. MusicXML works offline. The production web app reads one PDF page in the browser. The Windows launcher uses FastAPI and Audiveris for multi-page imports. Reloading restores the drill.

## Start practising

Choose a preview time on the home page. The default is six seconds. **Start practice** opens the chord drill, or you can open your own score directly. The PianoFlow logo takes you home without unloading the current piece.

Choose **Warm grand**, **Soft felt**, **Bright piano**, **Electric piano** or the original **Classic synth**. **Preview** plays a short chord and pauses playback. A sound change during playback takes effect at the current position. The browser remembers the sound per piece and the preview time across pieces when local storage is available. Saved preferences contain no score files.

## PDF setup on Windows

1. From the PianoFlow folder double-click **SetupPDF.cmd** once. Python 3.11+ and Windows Package Manager are required. The script checks Python packages and offers to install missing desktop tools using WinGet. Review Windows installer prompts. Missing downloads need internet access.
2. Double-click **StartPianoFlow.cmd**. Keep its terminal open. Use **Import PDF** in the new tab at http://127.0.0.1:8765. The file tab and Vite dev server support MusicXML only.
3. Click **Choose PDF** or drop one unlocked printed piano score into the box (up to 24 pages and 15 MiB). Check the filename, then click **Upload & import**. The score opens paused at measure one after recognition. Cancel discards the result and keeps your current score. An already running job can continue until completion or the four-minute timeout.
4. To compare the result with the PDF, click **Review notes**. Select the PDF page and score measure independently. Changes propagate along matched ties. **Apply & practise** loads the corrected score paused at the selected measure. **Cancel** discards edits. **Review notes** also works with directly imported MusicXML. Edits last until you change pieces or reload.
5. If recognition is unavailable or fails, **Pair with MusicXML** loads a matching file you supply alongside the page preview. Pairing does not recognize any notes. Confirm that both files describe the same piece.

The server binds only to the loopback address. It accepts PDF bytes, uses generated temporary folders, limits job concurrency to one, and removes working files after the request. The browser retains the selected file for page previews until you change pieces or reload. Nothing is sent to a cloud recognition service.

### Manual setup and troubleshooting

Install [Audiveris for Windows](https://audiveris.github.io/audiveris/_pages/tutorials/install/binaries/) and [Poppler](https://github.com/oschwartz10612/poppler-windows/releases). If auto-detection fails, set AUDIVERIS_PATH, PDFINFO_PATH and PDFTOPPM_PATH to absolute executable paths, then start the local service from that same terminal. In PowerShell from the project root use

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m backend.main --open
```

Visit http://127.0.0.1:8765/api/status to check executable discovery. Stop the server with Ctrl+C. A detected executable does not guarantee recognition. For missing notes, incorrect timing, unsupported clefs or complex polyphony, correct the score in a notation editor and import the resulting MusicXML.

## Open on Windows

From the project root in Git Bash run `start frontend/PianoFlow.html`. In PowerShell run `Start-Process .\frontend\PianoFlow.html`. Refresh any open standalone tab after rebuilding.

1. Select **Import MusicXML**. Try **examples/Timing-and-ties.musicxml** for a short chord and timing check. The imported score starts paused. Its short pickup leads into a sustained C and then a rest.
2. Press **Play**. Toggle **Sheet music** for the staff and select a measure to jump there. The shaded measure and vertical cursor follow the piano's clock. Blue represents the left hand and gold the right. On narrow screens scroll the staff or keyboard horizontally.
3. Choose a range, or select **One bar** and **Loop**. In single-bar mode the arrows move the practice selection. **All bars** restores the whole piece. The slider seeks inside the range. Speed changes preserve pitch.
4. Isolate either hand or choose **Swap hands** if the assignment is reversed. **Load drill** restores the original four-measure exercise. Switching windows pauses playback.

## Falling notes

**Fit piece** enlarges the keyboard around the score's pitch range. Select **88 keys** to return to the full layout. On narrow screens the piano can scroll horizontally. **Focus view** gives more height to the falling notes. **See ahead** sets 3, 6, 8 or 10 seconds of preview independent of playback speed. Shorter times put more space between fast notes.

**Lead-in** gives the first notes the full preview time before they sound. Turn it off for an immediate start. Restarting or choosing a measure prepares a new lead-in. Seeking with the slider, continuing after a pause and automatic loop repetitions skip the extra wait.

A split blue and gold bar means both hands share a key. Repeated attacks have a small gap. Very small bars omit the label so it cannot be cut off. The current pitch names and octaves appear under the piano.

## Public web beta on Vercel

Use the existing **frontend** Vercel project with root directory **frontend**, build command **npm run build** and output **dist/app**. Only that output directory should be served. Keep local scores, browser profiles and the Windows FastAPI service out of the deployment.

To test the production build locally from the repo root with frontend dependencies installed, run

```powershell
Set-Location frontend
npm.cmd run build
python -m http.server 18764 --bind 127.0.0.1 --directory dist/app
```

Open http://127.0.0.1:18764/ and choose **PDF**. Pick an unlocked, clearly printed piano score (15 MiB and 100 pages maximum). Choose a page, press **Recognize page**, then **Open in PianoFlow** or **Save MusicXML**. Check pitches, timing and hand assignments. **Review notes** can correct pitch and hand errors. Import MusicXML directly for more accurate results and complete pieces.

The [reader](frontend/reader/README.md) runs entirely on the visitor's device. Opening the picker loads PDF.js. Only starting a scan loads the large worker and models (roughly 165 MB total on first use). Model data can be cached in the browser. Scans run one page at a time for up to ten minutes each. Closing the dialog cancels the work. No server-side recognition, account or daily scan counter is required. Static downloads still consume hosting bandwidth. The build retrieves checksummed code and weights from GitHub. Keep the reader source download and attribution available.

After deployment, check the production URL in a private browser window and test playback, MusicXML and PDF import. The separate **vercel-site** package generated by **npm run build:public** remains a lightweight MusicXML-only option.

For the optional browser smoke test, leave the local production server running on port 18764. From the repo root in another terminal, install Playwright with `npm install --prefix tests --no-save --package-lock=false playwright` and `node tests/node_modules/playwright/cli.js install chromium`. Run `node tests/web-pdf.mjs path/to/exercise.pdf 1` to check preview and cancellation. Append `--scan` to test recognition and playback on a clear page of piano music. The test blocks external requests and uploads.

## Development

Use Node 26 with npm. In PowerShell from the project root run

```powershell
Set-Location frontend
npm.cmd install
npm.cmd run dev
```

Skip installation if dependencies are already present. Open the URL Vite prints. Stop with Ctrl+C. From the frontend directory run the following to check and rebuild both versions.

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run offline
node ..\tests\browser.mjs
node ..\tests\sounds.mjs
Set-Location ..
python -m unittest discover -s tests -p test_pdf.py -v
python -m tests.pdf_flow
node tests/pdf-browser.mjs
```

The production build writes dist/app. The offline build regenerates PianoFlow.html, also used by FastAPI. The browser test uses installed Edge on Windows, or an executable specified by EDGE_PATH. It runs the generated page with a controlled clock. The sound test renders each voice offline and checks signal level, release and differences between voices. PDF tests need Poppler, FastAPI and Uvicorn. The HTTP flow test uses a blank PDF and substitutes known MusicXML for Audiveris output. The final browser test replays these HTTP responses in Edge. It does not verify optical recognition accuracy or a live browser connection to FastAPI.

## Supported scores and limits

- Use UTF-8 partwise MusicXML (.musicxml or .xml) or an unencrypted .mxl archive with a standard manifest and stored or deflated entries. File and extracted score limits are 8 MiB each. Use one piano part or two aligned hand parts, up to 2,000 measures and 30,000 notes and rests.
- The parser reads divisions, duration, backup and forward movements, pitch and alter, chords, voices, rests, ties, time changes, pickups and numeric tempo markings. Tempo defaults to 80 quarter notes per minute. Repeats play once in written order. Grace notes, pedal, ornament performance, dynamics and expressive tempo curves are omitted.
- The SVG view is a simplified practice score. It redraws treble and bass staves with inline accidentals. Original page layout, beams, clef changes, key signatures, lyrics and complex voice spacing are not preserved. Dense chords or tuplets can overlap. Hand assignment uses staves, part names and part order. A global swap is available, individual edits are future work.
- The audio clock drives note timing, score position and falling notes. Attacks are triggered on animation frames, so a busy browser can delay them. The sound is a browser synth. This build has no Tone.js, sampled piano or OpenSheetMusicDisplay dependency.

## Remaining limitations

The editor changes pitch and hand only. It cannot add missing notes, edit durations, save corrections to disk or align PDF coordinates to the playback cursor. Handwritten scores and scans with skew, shadows or missing staff lines can produce unusable results. Check recognition before practising.
