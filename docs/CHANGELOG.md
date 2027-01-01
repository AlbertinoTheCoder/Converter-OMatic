# Changelog

## 1.0.12

- The **spritesheet cutter** no longer mistakes one-colour art for labels, and keeps dissolving figures, pairs of eyes and outlined frames with two characters in one piece.
- Loose petals, crossing strings and pairs of characters are cut as whole sprites, and a sprite no longer includes pixels of a neighbour that reaches into its box.
- Colour palettes and legends are left out unless you include them.

## 1.0.11

- Tidied the sidebar: five fuller groups instead of nine, roomier rows, a list that scrolls with a soft fade, and settings always visible at the bottom with the version number.
- The **spritesheet cutter** now leaves out labels with a drop shadow, keeps black outlines on sheets with loose sprites, and cuts outlined frames that share a border one by one.

## 1.0.10

- Sprite ZIPs now stay in the history after the app restarts.
- Fixed the desktop shortcut doing nothing when the app was opened again right after it closed. This fix is in the launcher, so existing installs get it by running the install command, not through **Check for updates**.

## 1.0.9

- Added a **spritesheet cutter**. Drop one or many sheets and it finds the background and every sprite by itself, then saves each sprite as a transparent PNG with its original pixels.
- Boxes can be moved, resized, drawn, merged, split and deleted, with undo and redo. Background colours can be picked from the sheet, and a **grid** mode cuts sheets with equal cells.
- Labels, credits and empty frames are left out of the ZIP. One click brings them back.

## 1.0.8

- Added a **workflows** group to the sidebar. Every saved workflow has its own page where you can see its steps, add files, follow the run and save the results.
- **Edit** on a workflow page opens it in the builder. Unsaved work in the builder is never replaced without asking.
- A running workflow is marked in the sidebar and keeps going while you use other tools.
- Fixed **Check for updates** on older installs: run the install command once, and later updates work from the app again.
- The installer no longer adds a second desktop shortcut when one already opens the app.

## 1.0.7

- Added **Workflow Builder**: drag tools onto a canvas, connect them into a chain and run it on one file or a batch of up to 100.
- Save, open, rename, copy and delete workflows. Four ready-made examples are included.
- See progress on every step, cancel at any time, and get a clear reason for each file that could not be processed.
- Branch into several results, or join a batch into one video. Original files are never changed.
- Redesigned the app around a working **O'Matic machine**: it shows your file type, the chosen output and the real progress of the job.
- New green-black look, clearer buttons and menus, smoother sidebar and tool changes, and file type badges in the session history.
- All 16 tools now fit in the sidebar at common window heights, and failed files show a red progress bar.

## 1.0.6

- Added local **Codec Converter** with H.264 / AVC MP4, H.265 / HEVC MP4 and VP9 WebM targets.
- Preserves source frame rate and original files; hardware H.264 encoding when available, with CPU fallback.

## 1.0.5

- Added offline **Code Translator**: Morse, Base64, binary, hexadecimal, URL encoding, ROT13 and Atbash.
- Instant bidirectional translation and one-click copy; no new dependencies.

## 1.0.4

- Added optional TikTok sign-in using a dedicated local Chrome profile and retry for MP3/MP4 downloads.
- Universal Converter can extract MP3, WAV, FLAC, AAC, OGG and M4A from video.

## 1.0.3

### Word Finder
- Turn on partial matching to find any word containing your search text. Exact and partial searches are both case-insensitive.
- Open the full transcript for each source, see highlighted matches, and click any word to jump to its timestamp.
- Reuse cached transcripts for repeat searches.
- Search supported public Instagram and Facebook clips. TikTok links are accepted, but some clips do not provide playable audio; import a local copy if a link fails.

### Browser
- The Converter O'Matic logo now appears in the browser tab.

Speech transcription still runs locally. Existing installations with the current speech model do not need to download it again.

## 1.0.2

- Import multiple local video and audio clips into Word Finder alongside YouTube links.
- Search for words and exact phrases, preview each match, and copy its timestamp. Speech recognition timestamps are estimates.
- Transcribe on your PC with optional CUDA acceleration and CPU fallback. Completed transcripts are cached locally; active transcription shows progress and can be cancelled.
- Check for updates after the app is visible. A small bottom-right button fades in only when there is a new release. The manual check stays in Settings.

## 1.0.1

- Load saved preferences without running hardware diagnostics on app launch.
- Avoid slow local connection retries in fresh Windows installs.
- Keep existing settings, history, and model files when updating.

## 1.0.0

First packaged Windows release.

- Desktop shortcut and local browser interface without a visible console window.
- Universal and batch conversion, video compression, trimming, merging, GIF creation, audio extraction, media inspection, link downloads, and Word Finder.
- Local audio cleanup and AI separation, with before-and-after audio playback.
- Local Real-ESRGAN 2× / 4× image upscaling and a separate pixel art scaler with nearest neighbor, cleanEdge, xBR and Scale2x.
- Signed release manifests, per-package SHA-256 verification, and in-app stable updates.