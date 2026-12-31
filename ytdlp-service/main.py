import asyncio
import ipaddress
import os
import shutil
import socket
import tempfile
from pathlib import Path
from urllib.parse import urlparse

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask
import yt_dlp

API_KEY = os.environ.get("OFFBEAT_API_KEY", "")
MAX_CONCURRENT = max(1, min(int(os.environ.get("MAX_CONCURRENT_DOWNLOADS", "1")), 3))
app = FastAPI(title="Offbeat yt-dlp service", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[x.strip() for x in os.environ.get("OFFBEAT_ALLOWED_ORIGINS", "*").split(",") if x.strip()],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Offbeat-Key"],
)
slots = asyncio.Semaphore(MAX_CONCURRENT)


class LinkRequest(BaseModel):
    url: str = Field(min_length=8, max_length=4096)
    playlist_index: int | None = Field(default=None, ge=1)


def authorize(key: str | None):
    if not API_KEY:
        raise HTTPException(503, "The media service has not been configured with an API key.")
    import hmac
    if not key or not hmac.compare_digest(key, API_KEY):
        raise HTTPException(401, "Enter your Offbeat service key in the app settings.")


def validate_url(value: str):
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        raise HTTPException(400, "Enter a valid public HTTP(S) media page.")
    host = parsed.hostname.rstrip(".").lower()
    if host in ("localhost",) or host.endswith((".localhost", ".local", ".internal")):
        raise HTTPException(400, "Private network addresses are not supported.")
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)}
    except socket.gaierror:
        raise HTTPException(400, "The source hostname could not be resolved.")
    for address in addresses:
        ip = ipaddress.ip_address(address)
        if not ip.is_global:
            raise HTTPException(400, "Private or non-public network addresses are not supported.")
    return value


def ydl_options(**extra):
    return {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": False,
        "ignoreerrors": False,
        "socket_timeout": 20,
        "retries": 2,
        "fragment_retries": 2,
        "restrictfilenames": True,
        "windowsfilenames": True,
        **extra,
    }


@app.get("/health")
def health():
    return {"status": "ok", "engine": "yt-dlp"}


@app.post("/info")
async def info(payload: LinkRequest, x_offbeat_key: str | None = Header(default=None)):
    authorize(x_offbeat_key)
    url = validate_url(payload.url)
    try:
        async with slots:
            with yt_dlp.YoutubeDL(ydl_options(extract_flat="in_playlist", skip_download=True)) as ydl:
                data = await asyncio.to_thread(ydl.extract_info, url, download=False)
        if not data:
            raise HTTPException(422, "yt-dlp could not extract media information from this link.")
        entries = data.get("entries")
        if entries is not None:
            items = []
            for index, entry in enumerate(entries, start=1):
                if not entry:
                    continue
                items.append({
                    "index": entry.get("playlist_index") or index,
                    "id": entry.get("id"),
                    "title": entry.get("title") or f"Playlist item {index}",
                    "duration": entry.get("duration"),
                    "thumbnail": entry.get("thumbnail"),
                    "webpage_url": entry.get("url") or entry.get("webpage_url") or url,
                })
            return {"type": "playlist", "title": data.get("title") or "Playlist", "count": len(items), "items": items}
        return {"type": "media", "title": data.get("title") or "Untitled media", "count": 1, "items": [{
            "index": 1,
            "id": data.get("id"),
            "title": data.get("title") or "Untitled media",
            "duration": data.get("duration"),
            "thumbnail": data.get("thumbnail"),
            "webpage_url": data.get("webpage_url") or url,
        }]}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, f"Unable to inspect this source: {str(exc)[:240]}")


@app.post("/download")
async def download(payload: LinkRequest, x_offbeat_key: str | None = Header(default=None)):
    authorize(x_offbeat_key)
    url = validate_url(payload.url)
    workdir = Path(tempfile.mkdtemp(prefix="offbeat-"))
    output = str(workdir / "%(title).120B-%(id)s.%(ext)s")
    opts = ydl_options(
        format="bv*+ba/b",
        outtmpl=output,
        merge_output_format="mp4",
        playlist_items=str(payload.playlist_index) if payload.playlist_index else None,
        noplaylist=payload.playlist_index is None,
    )
    try:
        async with slots:
            with yt_dlp.YoutubeDL(opts) as ydl:
                await asyncio.to_thread(ydl.download, [url])
        files = [p for p in workdir.iterdir() if p.is_file() and p.stat().st_size]
        if not files:
            raise HTTPException(422, "yt-dlp did not produce a downloadable media file.")
        result = max(files, key=lambda p: p.stat().st_size)
        mime = "video/mp4" if result.suffix.lower() in (".mp4", ".m4v") else "application/octet-stream"
        return FileResponse(
            result,
            media_type=mime,
            filename=result.name,
            background=BackgroundTask(shutil.rmtree, workdir, ignore_errors=True),
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )
    except HTTPException:
        shutil.rmtree(workdir, ignore_errors=True)
        raise
    except Exception as exc:
        shutil.rmtree(workdir, ignore_errors=True)
        raise HTTPException(422, f"Download failed: {str(exc)[:240]}")
