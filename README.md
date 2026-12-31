<div align="center">

<img src="docs/media/readme-hero.gif" width="100%" alt="Converter O'Matic — local media tools for Windows">

<br>

**One toolkit. Your files. Your PC.**

Convert, cut, compress, restore, transcribe and inspect media from one clean workspace.
No cloud processing, paid API keys or subscription required.

<a href="https://github.com/AlbertinoTheCoder/Converter-OMatic/releases/latest"><img alt="Download latest stable" src="https://img.shields.io/badge/DOWNLOAD-LATEST%20STABLE-c4ff72?style=for-the-badge&logo=github&logoColor=101510&labelColor=21262d"></a>
<a href="#quick-start"><img alt="One command install" src="https://img.shields.io/badge/INSTALL-ONE%20COMMAND-c4ff72?style=for-the-badge&logo=powershell&logoColor=white&labelColor=21262d"></a>

<img alt="Stable release" src="https://img.shields.io/github/v/release/AlbertinoTheCoder/Converter-OMatic?sort=semver&style=flat-square&label=stable&color=c4ff72">
<img alt="Windows 10 and 11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-c4ff72?style=flat-square&logo=windows">
<img alt="Downloads" src="https://img.shields.io/github/downloads/AlbertinoTheCoder/Converter-OMatic/total?style=flat-square&color=c4ff72">
<img alt="Local AI" src="https://img.shields.io/badge/AI-LOCAL-c4ff72?style=flat-square">
<a href="https://github.com/AlbertinoTheCoder/Converter-OMatic/actions/workflows/windows-release.yml"><img alt="Windows release workflow" src="https://github.com/AlbertinoTheCoder/Converter-OMatic/actions/workflows/windows-release.yml/badge.svg"></a>

[Quick start](#quick-start) · [What's inside](#whats-inside) · [In action](#in-action) · [Requirements](#requirements) · [Source & development](#source--development)

</div>

---

<a name="quick-start"></a>
<details open>
<summary><strong>01 / Quick start - install &amp; update</strong></summary>

> **One PowerShell command installs, updates, and launches the latest signed stable build.** No developer tools or GitHub account required.

Copy the entire line into Windows PowerShell:

~~~powershell
$p=Join-Path $env:TEMP ('converter-omatic-'+[guid]::NewGuid()+'.ps1'); try { Invoke-WebRequest -UseBasicParsing 'https://github.com/AlbertinoTheCoder/Converter-OMatic/releases/download/v1.0.10/Install.ps1' -OutFile $p -ErrorAction Stop; if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne 'EAB22054F58B959DDD685281F1ABF6983B13BDD73964E2F44178183E63EAB2B7'){throw 'Installer checksum mismatch'}; & ([ScriptBlock]::Create([IO.File]::ReadAllText($p))) -BootstrapPath $p } finally { Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue }
~~~

**01** Paste the command &nbsp; → &nbsp; **02** Wait for the verified components &nbsp; → &nbsp; **03** Open Converter O'Matic from the desktop

The command verifies the pinned bootstrap via SHA-256, then checks the signed manifest for the latest stable version. It installs the local backend and adds a desktop shortcut. The first download is about 1 GB, including offline AI models; future updates reuse unchanged files.

Already installed? Run the same command again to update. From 1.0.8 on, **Settings → Check for updates** works too. If you first installed 1.0.6 or older, run the command once to get there. Existing settings and media history are preserved.

</details>

<a name="whats-inside"></a>
<details>
<summary><strong>02 / All 17 tools</strong></summary>

<img src="docs/media/readme-modules.png" width="100%" alt="Four module cards: convert, edit, restore and find">

| | Tool | What it does |
| :-- | :-- | :-- |
| **CONVERT** | Universal converter | Convert video, audio and images; extract MP3, WAV, FLAC, AAC, OGG or M4A from video. |
| | Codec converter | Convert to H.264 / AVC MP4, H.265 / HEVC MP4 or VP9 WebM without overwriting the original. |
| | Batch conversion | Queue multiple files with shared or individual formats. |
| **AUTOMATE** | Workflow builder | Chain tools on a canvas and run them on one file or a batch of up to 100. Saved workflows get their own page in the sidebar. |
| **EDIT** | Video trimmer | Cut precisely with lossless or frame-accurate options. |
| | Video merger | Join clips in order, even when their formats differ. |
| | Audio cleaner | Remove background noise or separate vocals and instrumental tracks locally. |
| **COMPRESS** | Video compressor | Target a smaller file size. |
| **DOWNLOAD** | Video downloader | Save authorized public media links as MP4 or MP3, with quality and frame-rate controls. |
| **IMAGE** | Pixel art scaler | Nearest-neighbor, cleanEdge, xBR and Scale2x; preserve sharp pixels and transparency. |
| | Spritesheet cutter | Find every sprite on a sheet, fix the boxes by hand if needed, and save transparent PNGs in a ZIP. Grid mode included. |
| | AI image upscaler | Restore images at 2× and 4× with local Real-ESRGAN and a comparison slider. |
| **UTILITIES** | Word Finder | Find spoken words or phrases in local clips and supported links, with timestamps and clickable transcripts. |
| | Media inspector | See codec, duration, resolution, streams and other metadata. |
| | GIF maker | Choose a clip and preview the animation before exporting. |
| | Audio extractor | Extract audio with output quality controls. |
| | Code translator | Offline Morse, Base64, binary, hex, URL encoding, ROT13 and Atbash. |

</details>

<a name="in-action"></a>
<details>
<summary><strong>03 / Screenshots &amp; animated demos</strong></summary>

<table>
  <tr>
    <td width="50%" align="center"><b>PIXEL-PERFECT</b><br><sub>Keep every pixel sharp.</sub><br><a href="docs/media/pixel-art-scaler.png"><img src="docs/media/demo-pixel-scaler.gif" alt="Pixel art scaling demo" width="100%"></a></td>
    <td width="50%" align="center"><b>LOCAL AI UPSCALING</b><br><sub>Compare the original and restored image.</sub><br><a href="docs/media/ai-image-upscaler.png"><img src="docs/media/demo-ai-upscaler.gif" alt="Real-ESRGAN upscaling demo" width="100%"></a></td>
  </tr>
  <tr>
    <td width="50%" align="center"><b>PRECISE TRIMMING</b><br><sub>Cut what you want to keep.</sub><br><a href="docs/media/video-trimmer.png"><img src="docs/media/video-trimmer.png" width="100%" alt="Video trimmer timeline"></a></td>
    <td width="50%" align="center"><b>CLEANER AUDIO</b><br><sub>Listen before and after.</sub><br><a href="docs/media/audio-cleaner.png"><img src="docs/media/audio-cleaner.png" width="100%" alt="Audio cleaner preview"></a></td>
  </tr>
</table>

<details>
<summary><b>Explore the media inspector</b></summary>

<br>
<img src="docs/media/media-inspector.png" width="100%" alt="Converter O'Matic media inspector displaying video metadata">

</details>

All demos and screenshots in this gallery show the actual application. The animated hero and module graphics above are original illustrations of its local media workflow.

---

</details>

<a name="built-for-local-workflows"></a>
<details>
<summary><strong>04 / Local processing &amp; security</strong></summary>

<table>
<tr>
<td width="33%" valign="top"><b>01 / PRIVATE</b><br><br>Media processing runs on your PC. Local conversion and AI tools work offline after installation.</td>
<td width="33%" valign="top"><b>02 / ACCELERATED</b><br><br>Supported tools use your GPU when available, with a CPU fallback. No dedicated cloud GPU required.</td>
<td width="33%" valign="top"><b>03 / VERIFIED</b><br><br>Signed release manifests, component checksums, rollback and reusable downloads keep updates reliable.</td>
</tr>
</table>

</details>

<a name="requirements"></a>
<details>
<summary><strong>05 / System requirements</strong></summary>

- Windows 10 or 11 (64-bit) and a modern browser.
- Internet connection for initial installation, update checks and downloading authorized online media.
- Free storage for local runtimes, models, temporary files and exports.
- Optional DirectX 12-compatible GPU for supported AI tools. Word Finder can use NVIDIA CUDA with compatible CUDA 12 cuBLAS and cuDNN 9 libraries (not bundled); otherwise it uses the CPU.
- Optional Google Chrome for the dedicated TikTok sign-in fallback.

</details>

<a name="source--development"></a>
<details>
<summary><strong>06 / Source &amp; development</strong></summary>

One repository now contains the application source, documentation and signed stable distributions.

~~~text
Converter-OMatic/
├── src/           Application, installer, release scripts and tests
│   ├── app/       Local browser UI and backend
│   ├── components/ Portable runtimes and model metadata
│   ├── installer/ Windows bootstrap and updater
│   └── tests/     Regression tests and packaged-app QA
├── docs/          Development guide, changelog, notices and media
├── .github/       Manual signed release workflow
└── README.md      Start here
~~~

[Development guide](docs/DEVELOPMENT.md) · [Changelog](docs/CHANGELOG.md) · [Third-party notices](docs/THIRD-PARTY-NOTICES.md) · [All releases](https://github.com/AlbertinoTheCoder/Converter-OMatic/releases)

The release workflow uses GitHub Actions' repository-scoped token, not a personal access token. Release signing credentials stay encrypted, outside the source.

</details>

<a name="feedback"></a>
<details>
<summary><strong>07 / Feedback &amp; support</strong></summary>

Found a bug? [Open an issue](https://github.com/AlbertinoTheCoder/Converter-OMatic/issues/new) with your app version, Windows version, affected tool and exact error. Please don't upload private media or account information.

</details>

<div align="center">

---

**Converter O'Matic** · local media tools for Windows<br>
Your media stays yours.

<a href="https://github.com/AlbertinoTheCoder"><img alt="AlbertinoTheCoder" src="https://img.shields.io/badge/Made%20by-AlbertinoTheCoder-c4ff72?style=flat-square&logo=github&labelColor=21262d"></a>

</div>
