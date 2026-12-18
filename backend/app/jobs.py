"""Tiny in-memory background job runner (no database, single process)."""

from __future__ import annotations

import threading
import traceback
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable


class JobCancelled(Exception):
    pass


class UserFacingError(Exception):
    """An error whose message is safe to show to the user as-is."""


@dataclass
class Job:
    id: str
    kind: str
    project_id: str | None = None
    status: str = "running"  # running | done | error | cancelled
    progress: float = 0.0  # 0..1
    message: str = ""
    count: int = 0
    result: Any = None
    error: str | None = None
    cancel_event: threading.Event = field(default_factory=threading.Event)

    def check_cancelled(self) -> None:
        if self.cancel_event.is_set():
            raise JobCancelled()

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "kind": self.kind,
            "status": self.status,
            "progress": round(self.progress, 4),
            "message": self.message,
            "count": self.count,
            "result": self.result if self.status in ("done", "cancelled") else None,
            "error": self.error,
        }


class JobManager:
    def __init__(self) -> None:
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()

    def start(self, kind: str, fn: Callable[[Job], Any], project_id: str | None = None) -> Job:
        job = Job(id=uuid.uuid4().hex[:12], kind=kind, project_id=project_id)
        with self._lock:
            self._jobs[job.id] = job

        def runner() -> None:
            try:
                job.result = fn(job)
                if job.cancel_event.is_set():
                    job.status = "cancelled"
                else:
                    job.progress = 1.0
                    job.status = "done"
            except JobCancelled:
                job.status = "cancelled"
            except UserFacingError as exc:
                job.error = str(exc)
                job.status = "error"
            except Exception:  # noqa: BLE001 - never leak internals to the client
                traceback.print_exc()
                job.error = "Something went wrong while processing the video."
                job.status = "error"

        threading.Thread(target=runner, daemon=True, name=f"job-{kind}-{job.id}").start()
        return job

    def get(self, job_id: str) -> Job | None:
        return self._jobs.get(job_id)

    def cancel(self, job_id: str) -> Job | None:
        job = self._jobs.get(job_id)
        if job and job.status == "running":
            job.cancel_event.set()
        return job

    def cancel_for_project(self, project_id: str) -> None:
        for job in list(self._jobs.values()):
            if job.project_id == project_id and job.status == "running":
                job.cancel_event.set()
