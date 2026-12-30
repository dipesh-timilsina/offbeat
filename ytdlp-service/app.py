import os, re, tempfile, shutil, ipaddress, time
from pathlib import Path
from urllib.parse import urlparse
from fastapi import FastAPI, Request, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
import yt_dlp

app = FastAPI(title="Offbeat authorized media importer")
origins = [x.strip() for x in os.getenv("FRONTEND_ORIGIN", "").split(",") if x.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["POST","GET"], allow_headers=["Content-Type"], max_age=600)

allowed_domains = [x.strip().lower().lstrip(".") for x in os.getenv("ALLOWED_DOMAINS", "").split(",") if x.strip()]
requests_by_ip = {}

def validate_url(raw):
    if not isinstance(raw, str) or len(raw) > 4096:
        raise HTTPException(400, "Invalid media URL.")
    parsed = urlparse(raw)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.port:
        raise HTTPException(400, "Only public HTTPS media URLs are supported.")
    host = parsed.hostname.lower().rstrip(".")
    try:
        ip = ipaddress.ip_address(host)
        if not ip.is_global:
            raise HTTPException(403, "Private or non-public addresses are not allowed.")
        raise HTTPException(403, "IP-literal URLs are not supported.")
    except ValueError:
        pass
    if not allowed_domains or not any(host == d or host.endswith("." + d) for d in allowed_domains):
        raise HTTPException(403, "This source domain is not enabled. Only add sources that explicitly permit downloading and processing.")
    return raw

def rate_limit(request):
    ip = request.client.host if request.client else "unknown"
    now = time.time()
    recent = [t for t in requests_by_ip.get(ip, []) if now - t < 60]
    if len(recent) >= 5:
        raise HTTPException(429, "Please wait before starting another import.")
    recent.append(now)
    requests_by_ip[ip] = recent

@app.get("/health")
def health():
    return {"ok": True, "service": "offbeat-ytdlp"}

@app.post("/download")
async def download(request: Request):
    rate_limit(request)
    body = await request.json()
    url = validate_url(body.get("url") if isinstance(body, dict) else None)
    folder = Path(tempfile.mkdtemp(prefix="offbeat-"))
    try:
        options = {
            "outtmpl": str(folder / "%(id)s.%(ext)s"),
            "format": "bv*+ba/b",
            "merge_output_format": "mp4",
            "noplaylist": True,
            "no_warnings": True,
            "quiet": True,
            "socket_timeout": 20,
            "retries": 1,
            "fragment_retries": 1,
            "max_filesize": 500 * 1024 * 1024,
            "restrictfilenames": True,
            "overwrites": True,
        }
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=True)
        candidates = [p for p in folder.iterdir() if p.is_file() and p.stat().st_size > 0]
        if not candidates:
            raise RuntimeError("The source did not produce a downloadable media file.")
        file_path = max(candidates, key=lambda p: p.stat().st_size)
        if file_path.stat().st_size > 500 * 1024 * 1024:
            raise HTTPException(413, "Media exceeds the 500 MB import limit.")
        title = re.sub(r"[^A-Za-z0-9._ -]", "", str(info.get("title") or file_path.stem)).strip()
        filename = (title[:100] or "offbeat-media") + file_path.suffix
        media_type = "video/mp4" if file_path.suffix.lower() == ".mp4" else "application/octet-stream"
        return FileResponse(
            file_path,
            media_type=media_type,
            filename=filename,
            headers={"Cache-Control": "no-store", "X-Offbeat-Source": "yt-dlp"},
            background=BackgroundTask(shutil.rmtree, folder, ignore_errors=True),
        )
    except HTTPException:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    except Exception as exc:
        shutil.rmtree(folder, ignore_errors=True)
        message = str(exc).splitlines()[0][:240] or "Media processing failed."
        raise HTTPException(422, "Unable to process this permitted source: " + message)
