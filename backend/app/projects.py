"""Project storage: one temporary directory per imported video.

Nothing here is ever sent to the client except ids, names and numbers.
"""

from __future__ import annotations

import shutil
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(tempfile.mkdtemp(prefix="frame-extractor-"))


@dataclass
class Frame:
    id: str
    timestamp: float  # seconds, aligned with the browser's video.currentTime
    ext: str  # "jpg" | "png"
    source: str  # "manual" | "bulk"
    path: Path
    thumb_path: Path | None = None
    created: float = field(default_factory=time.time)

    def to_dict(self, project_id: str) -> dict:
        base = f"/api/projects/{project_id}/frames/{self.id}"
        return {
            "id": self.id,
            "timestamp": round(self.timestamp, 6),
            "format": self.ext,
            "source": self.source,
            "url": base,
            "thumbUrl": f"{base}?thumb=1" if self.thumb_path else base,
        }


@dataclass
class Project:
    id: str
    dir: Path
    name: str = "Untitled video"
    video_path: Path | None = None
    info: dict = field(default_factory=dict)  # duration, width, height, fps, start_time
    frames: dict[str, Frame] = field(default_factory=dict)
    lock: threading.Lock = field(default_factory=threading.Lock)
    ready: bool = False

    @property
    def frames_dir(self) -> Path:
        d = self.dir / "frames"
        d.mkdir(exist_ok=True)
        return d

    def public(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "videoUrl": f"/api/projects/{self.id}/video",
            "duration": self.info.get("duration", 0),
            "width": self.info.get("width", 0),
            "height": self.info.get("height", 0),
            "fps": self.info.get("fps", 0),
        }

    def add_frame(self, frame: Frame) -> None:
        with self.lock:
            self.frames[frame.id] = frame

    def remove_frames(self, ids: list[str]) -> int:
        removed = 0
        with self.lock:
            for fid in ids:
                frame = self.frames.pop(fid, None)
                if frame:
                    removed += 1
                    for p in (frame.path, frame.thumb_path):
                        if p:
                            p.unlink(missing_ok=True)
        return removed

    def has_frame_near(self, ts: float, tolerance: float) -> bool:
        with self.lock:
            return any(abs(f.timestamp - ts) < tolerance for f in self.frames.values())


class ProjectStore:
    def __init__(self) -> None:
        self._projects: dict[str, Project] = {}
        self._lock = threading.Lock()

    def create(self) -> Project:
        pid = uuid.uuid4().hex[:16]
        d = ROOT / pid
        d.mkdir(parents=True)
        project = Project(id=pid, dir=d)
        with self._lock:
            self._projects[pid] = project
        return project

    def get(self, pid: str) -> Project | None:
        return self._projects.get(pid)

    def delete(self, pid: str) -> bool:
        with self._lock:
            project = self._projects.pop(pid, None)
        if project:
            shutil.rmtree(project.dir, ignore_errors=True)
        return project is not None

    def delete_all(self) -> None:
        for pid in list(self._projects):
            self.delete(pid)
        shutil.rmtree(ROOT, ignore_errors=True)


def new_id() -> str:
    return uuid.uuid4().hex[:12]
