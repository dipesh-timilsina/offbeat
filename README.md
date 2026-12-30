# Offbeat

Offline-first audio and video player. No server, account, paid APIs or media uploads.

## Run locally

Use a local static web server, e.g. `python3 -m http.server 8000`, then open http://localhost:8000. Service workers require HTTPS or localhost.

## Deploy

Import the GitHub repository into a Vercel Hobby project with framework preset Other. No build or install command is needed. Output directory is the repository root.

## Use
- Import audio/video files, or authorized direct file URLs supporting CORS. URL imports limited to 512 MB and device quota. Streaming sites, protected services and URL extraction are not supported.
- IndexedDB stores actual media blobs and metadata locally. App shell is cached by a service worker. After initial online load and successful cache installation, imported audio/video can play offline.
- Create playlists, favorite items, search, choose queue, shuffle/repeat, use native video controls and supported fullscreen/PiP, Media Session, sleep timer.
- Playback codec and background support vary by browser and OS. Device storage can be evicted, especially without persistent storage; keep original files. No cloud sync.
- Uninstalling or clearing site data may remove files. Only import material you have permission to store.

Developed by Dipesh Timilsina.

