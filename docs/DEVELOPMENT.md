# Development and releases

All application and release code lives under `src/`: the browser UI and backend in `src/app/`, Windows bootstrap in `src/installer/`, and component hashes in `src/components/`. Run every build, signer, and regression command below from `src/` (first run `cd src`).

Run `node --test tests/*.test.mjs` and `node installer/installer-qa.mjs` on Windows with Node.js, FFmpeg and FFprobe available. Test the actual portable package before publishing.

The workflow builder shares its rules between the editor and the server through `app/workflow-core.mjs`. `app/workflow-server.mjs` stores workflows and runs each step through the existing tools in `app/toolbox.mjs`. With Chrome and Playwright available, `node tests/qa/workflow-browser-qa.mjs [screenshot folder]` checks the editor in a real browser.

The spritesheet cutter finds sprites in `app/sheet-core.mjs`, which has no page code and runs in Node. `app/sheet-worker.js` runs it away from the page and `app/sheet-ui.mjs` is the editor. `node tests/qa/sheet-browser-qa.mjs [screenshot folder]` checks it in Chrome with made-up sheets; set `CONVERTER_SHEET_DIR` to a folder of PNG sheets to cut those too.

The manual **Build and publish Windows stable** workflow uses the repository-scoped `GITHUB_TOKEN` with Contents write permission. It does not need a personal access token. Set `COMPONENT_BASELINE_RELEASE` to a verified stable tag containing the component zips. Set `RELEASE_SIGNING_KEY` as an encrypted Actions secret using the existing protected signer key; it must match `release-public-key.pem`. Never commit the private key or user data. The workflow only publishes after tests and an explicit `publish vVERSION` approval input. Keep the legacy bootstrap intact: it verifies signed manifests and reuses cached components.

The historical release tags and assets are preserved. The old release repository URL redirects here; do not recreate it, because earlier installed versions still use that URL.