"""Download videos from URLs (YouTube, Shorts, TikTok, direct links ...) with yt-dlp."""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from urllib.parse import urlparse

from .jobs import Job, JobCancelled, UserFacingError
from .projects import Project

MAX_FILESIZE = 4 * 1024**3  # 4 GB

# Prefer H.264 MP4 (plays everywhere, no re-encode needed), cap at 1080p to keep it light.
FORMAT = (
    "bv*[vcodec^=avc1][height<=1080]+ba[ext=m4a]/"
    "b[vcodec^=avc1][height<=1080][ext=mp4]/"
    "bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b"
)


def validate_url(url: str) -> str:
    url = (url or "").strip()
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise UserFacingError("Please enter a valid http(s) video URL.")
    return url


def _clean_error(msg: str, project: Project) -> str:
    msg = re.sub(r"\x1b\[[0-9;]*m", "", str(msg))
    msg = msg.replace(str(project.dir), "").replace("ERROR: ", "").strip()
    low = msg.lower()
    if "unsupported url" in low:
        return "This URL is not supported. Paste a link to a video page or a direct video file."
    if "private" in low or "sign in" in low or "login" in low:
        return "This video is private or requires signing in, so it cannot be downloaded."
    if "unavailable" in low or "404" in low or "not found" in low:
        return "The video is unavailable (removed, region-locked or the link is wrong)."
    if "max-filesize" in low or "larger than max" in low:
        return "The video is too large to import."
    # Keep the first line only and avoid leaking anything path-like.
    first = msg.splitlines()[0] if msg else ""
    first = re.sub(r"(/[\w.\-]+)+", "", first)[:200]
    return f"Download failed: {first}" if first else "Download failed."


def download(project: Project, url: str, job: Job, span: float = 0.8) -> Path:
    try:
        import yt_dlp
    except ImportError as exc:  # pragma: no cover
        raise UserFacingError("URL import is unavailable: yt-dlp is not installed on the server.") from exc

    dl_dir = project.dir / "download"
    dl_dir.mkdir(exist_ok=True)
    title_holder: dict[str, str] = {}

    def hook(d: dict) -> None:
        if job.cancel_event.is_set():
            raise JobCancelled()
        if d.get("status") == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            done = d.get("downloaded_bytes") or 0
            if total:
                job.progress = span * min(1.0, done / total)
            job.message = "Downloading video"
        elif d.get("status") == "finished":
            job.message = "Merging streams"

    opts = {
        "format": FORMAT,
        "merge_output_format": "mp4",
        "outtmpl": str(dl_dir / "source.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "max_filesize": MAX_FILESIZE,
        "progress_hooks": [hook],
        "restrictfilenames": True,
        "socket_timeout": 30,
        "retries": 3,
        "ffmpeg_location": shutil.which("ffmpeg") or None,
        # Recent YouTube extraction needs a JS runtime; use Node/Deno/Bun if present.
        "js_runtimes": {name: {} for name in ("deno", "node", "bun") if shutil.which(name)},
    }

    job.message = "Fetching video information"
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=True)
            if info and info.get("_type") == "playlist":
                entries = [e for e in (info.get("entries") or []) if e]
                info = entries[0] if entries else None
            if info:
                title_holder["title"] = info.get("title") or ""
    except JobCancelled:
        raise
    except Exception as exc:  # yt_dlp.utils.DownloadError and friends
        if job.cancel_event.is_set():
            raise JobCancelled() from exc
        raise UserFacingError(_clean_error(str(exc), project)) from exc

    files = [p for p in dl_dir.iterdir() if p.is_file() and not p.name.endswith((".part", ".ytdl"))]
    if not files:
        raise UserFacingError("The download finished but no video file was produced.")
    video = max(files, key=lambda p: p.stat().st_size)
    title = title_holder.get("title") or video.stem
    project.name = title[:120]
    return video
