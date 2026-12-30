# Offbeat media-processing service

This optional service runs yt-dlp remotely; users do not install yt-dlp locally. It is designed only for media sources whose owners and platform terms explicitly permit downloading and processing. It does not enable arbitrary YouTube downloading or bypass platform restrictions.

## Deploy on Render

1. In Render, create a new Blueprint and select this repository.
2. Set the Blueprint root directory to `ytdlp-service` (or create a Docker web service with this directory as its root).
3. Set `FRONTEND_ORIGIN` to the exact deployed Offbeat origin.
4. Set `ALLOWED_DOMAINS` to comma-separated domains that explicitly permit downloading (for example, `upload.wikimedia.org`). Do not add domains unless their terms and the content license permit this use.
5. Deploy and copy the service URL into `config.js` as `window.OFFBEAT_YTDLP_API`.

The free Render instance may sleep when idle, so the first request can take time. Imports are processed in temporary server storage, streamed back to the browser, and removed afterward. The service limits each import to 500 MB and applies a basic per-IP rate limit. Do not treat this as production-grade abuse protection.
