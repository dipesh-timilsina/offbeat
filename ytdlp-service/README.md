# Offbeat yt-dlp service

Personal-use API using the official yt-dlp engine, yt-dlp-ejs, Deno and FFmpeg. Media is downloaded to temporary service storage, streamed to the browser, then removed. It is not a media-hosting service.

## Deploy to Render

Create a Blueprint from this repository and select the root `render.yaml`. Render generates `OFFBEAT_API_KEY`. Keep it private. Configure the frontend with the deployed service URL in `config.js`; the browser asks for the key when importing and retains it only for the current tab session. After deployment, set `OFFBEAT_ALLOWED_ORIGINS` to the exact Offbeat website origin. CORS is not authentication.

## API

- `GET /health`
- `POST /info` with `{"url":"https://..."}` returns a media item or playlist entries.
- `POST /download` with `{"url":"https://..."}` downloads one media item.
- For a playlist entry, include `playlist_index` (1-based) and the original playlist URL.

Both POST endpoints require `X-Offbeat-Key`. Only use sources and media you are authorized to download. The service rejects non-public host addresses. Do not expose the API key publicly.

Render's free instance sleeps when idle, has limited memory/CPU and ephemeral storage. Large downloads and some sources may exceed free-tier limits.
