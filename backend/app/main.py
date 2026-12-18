"""Frame Extractor API (FastAPI)."""

from __future__ import annotations

import re
import shutil
import tempfile
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from . import downloader, media
from .jobs import JobManager, UserFacingError
from .projects import Frame, ProjectStore, new_id

MAX_UPLOAD_BYTES = 4 * 1024**3
MAX_FRAME_BYTES = 80 * 1024**2

projects = ProjectStore()
jobs = JobManager()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    projects.delete_all()  # remove every temporary file on shutdown


app = FastAPI(title="Frame Extractor API", lifespan=lifespan)


@app.exception_handler(UserFacingError)
async def user_error_handler(_request: Request, exc: UserFacingError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


def _project(pid: str):
    project = projects.get(pid)
    if not project:
        raise HTTPException(404, "Project not found. It may have been reset.")
    return project


def fmt_ts(seconds: float) -> str:
    """12.35 -> '00-12-350' (minutes-seconds-milliseconds)."""
    ms_total = int(round(max(0.0, seconds) * 1000))
    m, rem = divmod(ms_total, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{m:02d}-{s:02d}-{ms:03d}"


# ------------------------------------------------------------------------ import


@app.post("/api/projects/upload")
async def upload_video(file: UploadFile = File(...)):
    name = Path(file.filename or "video").name
    ext = Path(name).suffix.lower()
    if ext not in media.ALLOWED_UPLOAD_EXT:
        raise UserFacingError("Unsupported file type. Please upload an MP4, WebM or MOV video.")

    project = projects.create()
    project.name = Path(name).stem[:120] or "Untitled video"
    src = project.dir / f"upload{ext}"
    size = 0
    try:
        with src.open("wb") as out:
            while chunk := await file.read(4 * 1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise UserFacingError("The file is too large (max 4 GB).")
                out.write(chunk)
    except Exception:
        projects.delete(project.id)
        raise
    if size == 0:
        projects.delete(project.id)
        raise UserFacingError("The uploaded file is empty.")

    def run(job):
        try:
            media.prepare_video(project, src, job)
        except BaseException:
            projects.delete(project.id)
            raise
        return project.public()

    job = jobs.start("import", run, project.id)
    return {"jobId": job.id, "projectId": project.id}


class UrlImport(BaseModel):
    url: str


@app.post("/api/projects/url")
async def import_url(body: UrlImport):
    url = downloader.validate_url(body.url)
    project = projects.create()

    def run(job):
        try:
            src = downloader.download(project, url, job, span=0.8)
            media.prepare_video(project, src, job, base=0.8, span=0.2)
            shutil.rmtree(project.dir / "download", ignore_errors=True)
        except BaseException:
            projects.delete(project.id)
            raise
        return project.public()

    job = jobs.start("import", run, project.id)
    return {"jobId": job.id, "projectId": project.id}


@app.get("/api/projects/{pid}")
async def get_project(pid: str):
    project = _project(pid)
    if not project.ready:
        raise HTTPException(409, "The video is still being imported.")
    return {**project.public(), "frames": [f.to_dict(pid) for f in sorted(project.frames.values(), key=lambda f: f.timestamp)]}


@app.get("/api/projects/{pid}/video")
async def get_video(pid: str, download: int = 0):
    project = _project(pid)
    if not project.ready or not project.video_path:
        raise HTTPException(409, "The video is not ready yet.")
    media_type = "video/webm" if project.video_path.suffix == ".webm" else "video/mp4"
    # ?download=1 sends the full video (with its audio track) as an attachment.
    filename = f"{_safe_name(project.name, 'video')}{project.video_path.suffix}" if download else None
    return FileResponse(project.video_path, media_type=media_type, filename=filename)  # supports HTTP Range requests


@app.delete("/api/projects/{pid}")
async def delete_project(pid: str):
    jobs.cancel_for_project(pid)
    projects.delete(pid)
    return {"ok": True}


@app.post("/api/projects/{pid}/close")
async def close_project(pid: str):
    """Same as DELETE, for navigator.sendBeacon on page unload."""
    return await delete_project(pid)


# ------------------------------------------------------------------------ jobs


@app.get("/api/jobs/{job_id}")
async def get_job(job_id: str):
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found.")
    return job.to_dict()


@app.post("/api/jobs/{job_id}/cancel")
async def cancel_job(job_id: str):
    job = jobs.cancel(job_id)
    if not job:
        raise HTTPException(404, "Job not found.")
    return job.to_dict()


# ------------------------------------------------------------------------ frames


class BulkRequest(BaseModel):
    mode: Literal["fps", "interval", "scene"]
    value: float = Field(1.0, gt=0, le=240)
    sensitivity: float = Field(50, ge=1, le=100)
    start: float = Field(0, ge=0)
    end: float = Field(0, ge=0)  # 0 = until the end
    maxFrames: int = Field(500, ge=1, le=10000)
    format: Literal["jpg", "png"] = "png"
    quality: int = Field(92, ge=1, le=100)


@app.post("/api/projects/{pid}/bulk")
async def bulk_extract(pid: str, body: BulkRequest):
    project = _project(pid)
    if not project.ready:
        raise HTTPException(409, "The video is not ready yet.")
    if body.mode == "fps" and body.value > 120:
        raise UserFacingError("FPS must be 120 or lower.")
    opts = media.BulkOptions(
        mode=body.mode, value=body.value, sensitivity=body.sensitivity, start=body.start, end=body.end,
        max_frames=body.maxFrames, fmt=body.format, quality=body.quality,
    )  # fmt: skip
    job = jobs.start("bulk", lambda j: media.bulk_extract(project, opts, j), pid)
    return {"jobId": job.id}


@app.post("/api/projects/{pid}/frames")
async def add_manual_frame(pid: str, file: UploadFile = File(...), timestamp: float = Form(...)):
    project = _project(pid)
    ctype = (file.content_type or "").lower()
    ext = {"image/jpeg": "jpg", "image/png": "png"}.get(ctype)
    if not ext:
        raise UserFacingError("Frames must be JPG or PNG images.")
    data = await file.read()
    if not data or len(data) > MAX_FRAME_BYTES:
        raise UserFacingError("Invalid frame image.")
    fid = new_id()
    path = project.frames_dir / f"{fid}.{ext}"
    path.write_bytes(data)
    thumb = project.frames_dir / f"{fid}.thumb.jpg"
    has_thumb = media.make_thumbnail(path, thumb)
    frame = Frame(
        id=fid, timestamp=max(0.0, float(timestamp)), ext=ext, source="manual",
        path=path, thumb_path=thumb if has_thumb else None,
    )  # fmt: skip
    project.add_frame(frame)
    return frame.to_dict(pid)


class ExactFrameRequest(BaseModel):
    timestamp: float = Field(0, ge=0)
    last: bool = False  # True = the real final frame of the video
    format: Literal["jpg", "png"] = "png"
    quality: int = Field(95, ge=1, le=100)


@app.post("/api/projects/{pid}/frames/exact")
async def add_exact_frame(pid: str, body: ExactFrameRequest):
    """Lossless, colour-exact frame straight from the video file (FFmpeg), not from the browser canvas."""
    project = _project(pid)
    if not project.ready:
        raise HTTPException(409, "The video is not ready yet.")
    frame = await run_in_threadpool(media.extract_exact, project, body.timestamp, body.last, body.format, body.quality)
    return frame.to_dict(pid)


@app.get("/api/projects/{pid}/frames/{fid}")
async def get_frame(pid: str, fid: str, thumb: int = 0, download: int = 0):
    project = _project(pid)
    frame = project.frames.get(fid)
    if not frame:
        raise HTTPException(404, "Frame not found.")
    if thumb and frame.thumb_path and frame.thumb_path.exists():
        return FileResponse(frame.thumb_path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})
    media_type = "image/png" if frame.ext == "png" else "image/jpeg"
    filename = f"frame_{fmt_ts(frame.timestamp)}.{frame.ext}" if download else None
    return FileResponse(
        frame.path, media_type=media_type, filename=filename,
        headers={"Cache-Control": "private, max-age=86400"},
    )  # fmt: skip


class FrameIds(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=20000)


@app.post("/api/projects/{pid}/frames/delete")
async def delete_frames(pid: str, body: FrameIds):
    project = _project(pid)
    return {"deleted": project.remove_frames(body.ids)}


@app.post("/api/projects/{pid}/frames/clear")
async def clear_frames(pid: str):
    project = _project(pid)
    return {"deleted": project.remove_frames(list(project.frames))}


def _safe_name(name: str, fallback: str = "frames") -> str:
    cleaned = re.sub(r"[^\w\-]+", "_", name).strip("_")
    return cleaned[:60] or fallback


@app.post("/api/projects/{pid}/zip")
async def zip_frames(pid: str, body: FrameIds):
    project = _project(pid)
    frames = [project.frames[i] for i in dict.fromkeys(body.ids) if i in project.frames]
    if not frames:
        raise UserFacingError("Select at least one frame to download.")
    frames.sort(key=lambda f: f.timestamp)
    tmp = tempfile.NamedTemporaryFile(prefix="frames-", suffix=".zip", dir=project.dir, delete=False)
    tmp.close()
    width = max(3, len(str(len(frames))))
    with zipfile.ZipFile(tmp.name, "w", compression=zipfile.ZIP_STORED) as zf:
        for i, frame in enumerate(frames, start=1):
            zf.write(frame.path, arcname=f"frame_{i:0{width}d}_{fmt_ts(frame.timestamp)}.{frame.ext}")
    return FileResponse(
        tmp.name, media_type="application/zip", filename=f"{_safe_name(project.name)}_frames.zip",
        background=BackgroundTask(lambda: Path(tmp.name).unlink(missing_ok=True)),
    )  # fmt: skip


@app.get("/api/health")
async def health():
    try:
        import yt_dlp  # noqa: F401

        ytdlp = True
    except ImportError:
        ytdlp = False
    return {"ok": True, "ffmpeg": bool(shutil.which("ffmpeg")), "ytdlp": ytdlp}


# Serve the built frontend (frontend/dist) when present, so one process runs everything.
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
