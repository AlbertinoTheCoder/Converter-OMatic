# Development and releases

Application source is in `app/`, Windows bootstrap in `installer/`, and component hashes in `components/`.

Run `node --test release-support.test.mjs tests/*.test.mjs` and `node installer/installer-qa.mjs` on Windows with Node.js, FFmpeg and FFprobe available. Test the actual portable package before publishing.

The manual **Build and publish Windows stable** workflow uses the repository-scoped `GITHUB_TOKEN` with Contents write permission. It does not need a personal access token. Set `COMPONENT_BASELINE_RELEASE` to a verified stable tag containing the component zips. Set `RELEASE_SIGNING_KEY` as an encrypted Actions secret using the existing protected signer key; it must match `release-public-key.pem`. Never commit the private key or user data. The workflow only publishes after tests and an explicit `publish vVERSION` approval input. Keep the legacy bootstrap intact: it verifies signed manifests and reuses cached components.

The historical release tags and assets are preserved. The old release repository URL redirects here; do not recreate it, because earlier installed versions still use that URL.