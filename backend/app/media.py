"""FFmpeg / FFprobe helpers: probing, making a video browser-playable, bulk extraction."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import threading
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path

from .jobs import Job, JobCancelled, UserFacingError
from .projects import Frame, Project, new_id

FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = shutil.which("ffprobe") or "ffprobe"

THUMB_WIDTH = 400
ALLOWED_UPLOAD_EXT = {".mp4", ".webm", ".mov", ".m4v", ".mkv", ".avi"}


# --------------------------------------------------------------------------- probe


def probe(path: Path) -> dict:
    try:
        out = subprocess.run(
            [FFPROBE, "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(path)],
            capture_output=True,
            text=True,
            timeout=60,
            check=True,
        ).stdout
        data = json.loads(out)
    except (subprocess.SubprocessError, json.JSONDecodeError) as exc:
        raise UserFacingError("This file could not be read as a video.") from exc

    streams = data.get("streams", [])
    video = next(
        (s for s in streams if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic")),
        None,
    )
    if not video:
        raise UserFacingError("No video stream was found in this file.")
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    fmt = data.get("format", {})

    def _f(v, default=0.0):
        try:
            return float(v)
        except (TypeError, ValueError):
            return default

    duration = _f(fmt.get("duration")) or _f(video.get("duration"))
    fps = 0.0
    for key in ("avg_frame_rate", "r_frame_rate"):
        try:
            fr = Fraction(video.get(key, "0/1"))
            if 0 < fr < 1000:
                fps = float(fr)
                break
        except (ValueError, ZeroDivisionError):
            continue

    width, height = int(video.get("width") or 0), int(video.get("height") or 0)
    rotation = 0
    for sd in video.get("side_data_list", []) or []:
        if "rotation" in sd:
            rotation = int(_f(sd["rotation"]))
    if abs(rotation) in (90, 270):
        width, height = height, width

    if duration <= 0:
        raise UserFacingError("The video duration could not be determined.")

    return {
        "duration": round(duration, 6),
        "width": width,
        "height": height,
        "fps": round(fps, 6),
        "start_time": _f(video.get("start_time")),
        "vcodec": video.get("codec_name", ""),
        "pix_fmt": video.get("pix_fmt", ""),
        "color_space": video.get("color_space", ""),
        "color_range": video.get("color_range", ""),
        "acodec": audio.get("codec_name", "") if audio else "",
        "format_name": fmt.get("format_name", ""),
    }


# ----------------------------------------------------------------- make playable


def _playable_plan(info: dict, ext: str) -> str:
    """Return 'as_is', 'remux' or 'transcode'."""
    v, a, pix, fmt = info["vcodec"], info["acodec"], info["pix_fmt"], info["format_name"]
    is_mp4 = "mp4" in fmt or "mov" in fmt
    is_webm = "webm" in fmt and ext == ".webm"
    h264_ok = v == "h264" and pix in ("yuv420p", "yuvj420p")
    video_ok = h264_ok or v in ("vp8", "vp9", "av1")
    if not video_ok:
        return "transcode"
    if abs(info["start_time"]) > 0.001:
        return "remux"  # normalise the timeline so browser time == ffmpeg time
    if is_webm and a in ("", "opus", "vorbis"):
        return "as_is"
    if is_mp4 and a in ("", "aac", "mp3", "opus"):
        return "as_is"
    return "remux"


def _run_with_progress(cmd: list[str], job: Job, duration: float, base: float, span: float) -> None:
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    _kill_on_cancel(proc, job)
    assert proc.stdout
    for line in proc.stdout:
        if line.startswith("out_time_us=") and duration > 0:
            try:
                t = int(line.split("=", 1)[1]) / 1_000_000
                job.progress = base + span * max(0.0, min(1.0, t / duration))
            except ValueError:
                pass
    proc.wait()
    job.check_cancelled()
    if proc.returncode != 0:
        raise UserFacingError("The video could not be converted to a playable format.")


def _kill_on_cancel(proc: subprocess.Popen, job: Job) -> None:
    def watch() -> None:
        while proc.poll() is None:
            if job.cancel_event.wait(0.2):
                proc.kill()
                return

    threading.Thread(target=watch, daemon=True).start()


def prepare_video(project: Project, src: Path, job: Job, base: float = 0.0, span: float = 1.0) -> None:
    """Probe `src` and make sure the project has a browser-playable video."""
    job.message = "Analyzing video"
    info = probe(src)
    plan = _playable_plan(info, src.suffix.lower())
    target = project.dir / "video.mp4"

    if plan == "as_is":
        final = project.dir / f"video{src.suffix.lower()}"
        if src != final:
            src.rename(final)
    else:
        job.message = "Converting video for playback" if plan == "transcode" else "Preparing video"
        vcodec = (
            ["-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p"]
            if plan == "transcode"
            else ["-c:v", "copy"]
        )
        acodec = ["-c:a", "copy"] if info["acodec"] == "aac" else ["-c:a", "aac", "-b:a", "192k"]
        cmd = [
            FFMPEG, "-nostdin", "-y", "-loglevel", "error", "-i", str(src),
            "-map", "0:v:0", "-map", "0:a:0?", *vcodec, *acodec,
            "-movflags", "+faststart", "-avoid_negative_ts", "make_zero",
            "-progress", "pipe:1", "-nostats", str(target),
        ]  # fmt: skip
        _run_with_progress(cmd, job, info["duration"], base, span)
        src.unlink(missing_ok=True)
        final = target
        info = probe(final)

    project.video_path = final
    project.info = info
    project.ready = True


# ------------------------------------------------------------------ bulk extract


@dataclass
class BulkOptions:
    mode: str  # fps | interval | scene
    value: float  # fps or seconds (ignored for scene)
    sensitivity: float  # 1..100 (scene)
    start: float
    end: float
    max_frames: int
    fmt: str  # jpg | png
    quality: int  # 1..100 (jpg)


_SHOWINFO_RE = re.compile(r"\[Parsed_showinfo_(\d+) @ [^\]]+\] (.*)")
_PTS_RE = re.compile(r"\bpts:\s*(-?\d+)")
_TB_RE = re.compile(r"config in time_base:\s*(\d+)/(\d+)")


def _scene_threshold(sensitivity: float) -> float:
    s = max(1.0, min(100.0, sensitivity))
    return round(0.05 + (100.0 - s) / 100.0 * 0.55, 4)  # 100 -> 0.05 (very sensitive), 1 -> ~0.6


def bulk_extract(project: Project, opts: BulkOptions, job: Job) -> dict:
    info = project.info
    duration = info["duration"]
    start = max(0.0, min(opts.start, duration))
    end = min(duration, opts.end) if opts.end > 0 else duration
    if end - start < 0.001:
        raise UserFacingError("The end timestamp must be after the start timestamp.")
    offset = info.get("start_time", 0.0)  # 0 for prepared videos, kept for safety
    t0 = start + offset

    if opts.mode in ("fps", "interval"):
        interval = 1.0 / opts.value if opts.mode == "fps" else opts.value
        if not (0.001 <= interval <= 3600):
            raise UserFacingError("Please choose a valid extraction rate.")
        # First decoded frame at or after each grid point start + k*interval.
        # Duplicate source frames can never be selected twice.
        expr = f"gt(isnan(prev_t)+gt(floor((t-{t0:.6f})/{interval:.6f})\\,floor((prev_t-{t0:.6f})/{interval:.6f}))\\,0)"
    elif opts.mode == "scene":
        thr = _scene_threshold(opts.sensitivity)
        min_gap = 0.25
        expr = f"if(isnan(prev_selected_t)\\,1\\,gt(scene\\,{thr})*gte(t-prev_selected_t\\,{min_gap}))"
    else:
        raise UserFacingError("Unknown extraction mode.")

    work = project.dir / f"bulk-{job.id}"
    work.mkdir()
    ext = "png" if opts.fmt == "png" else "jpg"
    q = round(2 + (100 - max(1, min(100, opts.quality))) / 99 * 29)  # ffmpeg mjpeg qscale 2 (best) .. 31
    enc = ["-compression_level", "3"] if ext == "png" else ["-q:v", str(q)]
    max_frames = max(1, min(int(opts.max_frames or 10000), 10000))

    filt = (
        f"[0:v]showinfo=checksum=0,select='{expr}',showinfo=checksum=0,split[raw][small];"
        f"[raw]{color_filter(info, ext)}[full];"
        f"[small]scale='min({THUMB_WIDTH},iw)':-2[thumb]"
    )
    cmd = [
        FFMPEG, "-nostdin", "-hide_banner", "-nostats", "-loglevel", "info",
        "-ss", f"{start:.6f}", "-t", f"{end - start:.6f}", "-copyts", "-i", str(project.video_path),
        "-an", "-sn", "-filter_complex", filt,
        "-map", "[full]", "-fps_mode", "passthrough", "-frames:v", str(max_frames), *enc, str(work / f"f%06d.{ext}"),
        "-map", "[thumb]", "-fps_mode", "passthrough", "-frames:v", str(max_frames), "-q:v", "4", str(work / "t%06d.jpg"),
    ]  # fmt: skip

    job.message = "Extracting frames"
    proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, errors="replace")
    _kill_on_cancel(proc, job)

    time_bases: dict[str, Fraction] = {}
    selected_pts: list[int] = []
    span = end - start
    assert proc.stderr
    for line in proc.stderr:
        m = _SHOWINFO_RE.search(line)
        if not m:
            continue
        idx, rest = m.group(1), m.group(2)
        tb = _TB_RE.search(rest)
        if tb:
            time_bases.setdefault(idx, Fraction(int(tb.group(1)), int(tb.group(2))))
            continue
        pm = _PTS_RE.search(rest)
        if not pm:
            continue
        pts = int(pm.group(1))
        if idx == "0":
            tbase = time_bases.get("0")
            if tbase:
                job.progress = max(0.0, min(0.99, (float(pts * tbase) - t0) / span))
        else:
            if len(selected_pts) < max_frames:
                selected_pts.append(pts)
                job.count = len(selected_pts)
                if len(selected_pts) >= max_frames:
                    job.progress = 0.99
    proc.wait()
    cancelled = job.cancel_event.is_set()
    if not cancelled and proc.returncode != 0:
        shutil.rmtree(work, ignore_errors=True)
        raise UserFacingError("Frame extraction failed for this video.")

    tb_sel = time_bases.get("2") or time_bases.get("0") or Fraction(1, 1000)
    fps = info.get("fps") or 0
    tolerance = (0.5 / fps) if fps else 0.001
    frames_dir = project.frames_dir
    added: list[Frame] = []
    skipped = 0
    usable = len(selected_pts) - (1 if cancelled and selected_pts else 0)  # last file may be partial
    for i in range(usable):
        src = work / f"f{i + 1:06d}.{ext}"
        thumb = work / f"t{i + 1:06d}.jpg"
        if not src.exists():
            continue
        ts = max(0.0, float(selected_pts[i] * tb_sel) - offset)
        if project.has_frame_near(ts, tolerance):
            skipped += 1
            continue
        fid = new_id()
        dst = frames_dir / f"{fid}.{ext}"
        src.rename(dst)
        tdst = None
        if thumb.exists():
            tdst = frames_dir / f"{fid}.thumb.jpg"
            thumb.rename(tdst)
        frame = Frame(id=fid, timestamp=ts, ext=ext, source="bulk", path=dst, thumb_path=tdst)
        project.add_frame(frame)
        added.append(frame)
    shutil.rmtree(work, ignore_errors=True)

    job.count = len(added)
    result = {"frames": [f.to_dict(project.id) for f in added], "skipped": skipped}
    if cancelled:
        job.result = result
        raise JobCancelled()
    return result


# --------------------------------------------------------------- colour-exact RGB


_MATRIX = {
    "bt709": "bt709",
    "smpte170m": "bt601",
    "bt470bg": "bt601",
    "bt601": "bt601",
    "bt2020nc": "bt2020",
    "bt2020c": "bt2020",
    "smpte240m": "smpte240m",
    "fcc": "fcc",
}


def color_filter(info: dict, fmt: str) -> str:
    """YUV -> RGB with the video's real colour matrix and range (not FFmpeg's BT.601 guess).

    Untagged HD video (most AI generators) is treated as BT.709 limited range, like browsers do.
    """
    space = (info.get("color_space") or "").lower()
    matrix = _MATRIX.get(space) or ("bt709" if (info.get("height") or 0) >= 720 or (info.get("width") or 0) >= 1280 else "bt601")
    rng = "pc" if (info.get("color_range") or "").lower() in ("pc", "jpeg") or info.get("pix_fmt", "").startswith("yuvj") else "tv"
    out_fmt = "rgb24" if fmt == "png" else "yuvj444p"  # JPEG: full-range 4:4:4, no chroma loss
    return (
        f"scale=in_color_matrix={matrix}:in_range={rng}:out_range=pc"
        f":flags=accurate_rnd+full_chroma_int+full_chroma_inp,format={out_fmt}"
    )


def _encoder_args(fmt: str, quality: int) -> list[str]:
    if fmt == "png":
        return ["-compression_level", "3"]
    q = round(2 + (100 - max(1, min(100, quality))) / 99 * 29)
    return ["-q:v", str(q)]


_PTS_TIME_RE = re.compile(r"pts_time:\s*(-?[\d.]+)")


def extract_exact(project: Project, timestamp: float, last: bool, fmt: str, quality: int) -> Frame:
    """Extract one frame losslessly with FFmpeg.

    - `last=False`: the frame the browser shows at `timestamp` (last frame with pts <= timestamp).
    - `last=True`: the true final frame of the video.
    """
    info = project.info
    duration = info["duration"]
    offset = info.get("start_time", 0.0)
    ext = "png" if fmt == "png" else "jpg"
    fid = new_id()
    out = project.frames_dir / f"{fid}.{ext}"
    color = color_filter(info, ext)

    if last:
        seek = ["-sseof", "-2"] if duration > 2.5 else []
        vf = f"showinfo=checksum=0,{color}"
        cmd = [FFMPEG, "-nostdin", "-hide_banner", "-nostats", "-loglevel", "info", *seek, "-copyts",
               "-i", str(project.video_path), "-an", "-sn", "-vf", vf, "-fps_mode", "passthrough",
               "-update", "1", *_encoder_args(ext, quality), "-y", str(out)]  # fmt: skip
    else:
        t = max(0.0, min(float(timestamp), duration)) + offset
        start = max(0.0, t - 2.0)
        target = t + 1e-4  # the frame on screen is the last one that started at or before t
        vf = f"select='lte(t\\,{target:.6f})',showinfo=checksum=0,{color}"
        cmd = [FFMPEG, "-nostdin", "-hide_banner", "-nostats", "-loglevel", "info",
               "-ss", f"{start:.6f}", "-t", f"{(t - start) + 0.5:.6f}", "-copyts", "-i", str(project.video_path),
               "-an", "-sn", "-vf", vf, "-fps_mode", "passthrough",
               "-update", "1", *_encoder_args(ext, quality), "-y", str(out)]  # fmt: skip

    proc = subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=120)
    times = [
        float(m.group(1))
        for line in proc.stderr.splitlines()
        if "Parsed_showinfo" in line and (m := _PTS_TIME_RE.search(line))
    ]
    if proc.returncode != 0 or not out.exists() or out.stat().st_size == 0:
        out.unlink(missing_ok=True)
        raise UserFacingError("The frame could not be extracted.")

    ts = (times[-1] - offset) if times else (duration if last else float(timestamp))
    thumb = project.frames_dir / f"{fid}.thumb.jpg"
    has_thumb = make_thumbnail(out, thumb)
    frame = Frame(
        id=fid, timestamp=max(0.0, ts), ext=ext, source="manual",
        path=out, thumb_path=thumb if has_thumb else None,
    )  # fmt: skip
    project.add_frame(frame)
    return frame


# ------------------------------------------------------------------- thumbnails


def make_thumbnail(src: Path, dst: Path) -> bool:
    try:
        subprocess.run(
            [FFMPEG, "-nostdin", "-y", "-loglevel", "error", "-i", str(src),
             "-vf", f"scale='min({THUMB_WIDTH},iw)':-2", "-q:v", "4", str(dst)],
            check=True, timeout=30, capture_output=True,
        )  # fmt: skip
        return True
    except subprocess.SubprocessError:
        return False

