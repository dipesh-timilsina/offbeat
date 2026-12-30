# Offbeat

Offline-first audio and video library. No account, paid APIs or permanent server-side media storage.

## Local development
Run `python3 -m http.server 8000` and open http://localhost:8000. Direct imports work locally. The optional relay runs as a Vercel Node.js function. Service workers require HTTPS or localhost.

## Deployment
Static frontend and an optional streaming Node.js function on Vercel Hobby. No install or build command. Output directory is the repository root. No paid storage is required.

## Use
- Import local audio/video, or authorized direct HTTP(S) media URLs. Download jobs run independently, can be canceled individually, and save completed files automatically. There is no app-imposed size cap; browser quota and source/provider limits still apply.
- The browser downloads files directly whenever possible; on compatible browsers large downloads are staged to temporary origin-private files, then saved as IndexedDB blobs. Other browsers use memory-backed chunks. Storage may require additional temporary space.
- If a cross-origin request fails, an optional Vercel relay can stream approved public HTTPS direct files. Default allowlist: `https://upload.wikimedia.org/wikipedia/commons/`. To add a controlled, authorized source, set `OFFBEAT_ALLOWED_MEDIA_PREFIXES` to comma-separated HTTPS URL prefixes ending in slash, with non-root paths. Only approve sources that permit downloading and proxying. Signed URLs, credentials, query parameters, redirects, private addresses, and protected streaming services are not relayed.
- The relay is subject to Vercel Hobby free quotas and a 300-second Hobby execution timeout. Direct browser downloads are not subject to the relay timeout.
- Optional yt-dlp service: configure `window.OFFBEAT_YTDLP_API` in `config.js` with your deployed service URL. The service extracts supported links and imports every item in a playlist separately into the existing browser library. It uses yt-dlp, yt-dlp-ejs, Deno and FFmpeg. The browser prompts for the private service key and keeps it only for the current tab session. Deploy using the root `render.yaml`; keep `OFFBEAT_API_KEY` private and set `OFFBEAT_ALLOWED_ORIGINS` to your exact Offbeat origin. Service files are temporary and cleaned after each response. Render free-tier resources may limit large downloads or long jobs. Only download content you are authorized to use; DRM and access controls are not bypassed.
- IndexedDB retains actual media blobs and metadata locally. The service worker caches the app shell. After a successful cache installation, imported audio and video can be played offline.
- Playlists, favorites, search, queue, shuffle/repeat, native video controls, supported fullscreen/PiP and Media Session, sleep timer, and storage settings remain available.
- Codec and background-playback support vary by browser and OS. Browser-managed storage can be evicted; keep original files. No cloud sync. Clearing site data can erase the library.

Developed by Dipesh Timilsina.
