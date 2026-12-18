# Frame Extractor

Extract individual frames from videos — manually at exact timestamps, or in bulk (FPS, interval or scene changes) — then select and download them as a ZIP.

- **Frontend:** React + TypeScript + Vite, Tailwind CSS, Lucide icons (`frontend/`)
- **Backend:** Python + FastAPI, FFmpeg, yt-dlp (`backend/`)
- No database. Everything for a video lives in a temporary folder that is deleted on **New video**, when the tab closes, or when the server stops.

## Requirements

- Python 3.10+
- Node.js 18+
- FFmpeg and FFprobe on `PATH` (`sudo apt install ffmpeg`)
- Optional, for some YouTube videos: a JavaScript runtime (Deno or Node 20+) that yt-dlp can use

## Setup

```bash
cd backend
python3 -m venv .venv            # needs python3-venv; see note below
.venv/bin/pip install -r requirements.txt
cd ../frontend
npm install
```

> On Debian/Ubuntu without `python3-venv`/`python3-pip`, either `sudo apt install python3-venv python3-pip`,
> or create the venv with `python3 -m venv --without-pip .venv` and bootstrap pip with the official
> `get-pip.py` from https://bootstrap.pypa.io/get-pip.py.

## Run (development)

```bash
./run.sh
```

Open http://localhost:5173. Vite proxies `/api` to the backend on port 8000. Keeping the video same-origin means the browser can read its pixels for manual capture.

## Run (single server)

```bash
cd frontend && npm run build && cd ..
backend/.venv/bin/uvicorn app.main:app --app-dir backend --port 8000
```

Open http://localhost:8000. FastAPI serves the built frontend from `frontend/dist`.

## How it works

| Feature | Where | How |
| --- | --- | --- |
| Upload | backend | File streamed to a temp folder, probed with ffprobe. Videos a browser can't play (HEVC, ProRes, MPEG-4 Part 2, MKV/AVI…) are remuxed or converted to H.264 MP4 so playback and extraction share one timeline. |
| URL import | backend | yt-dlp (YouTube, Shorts, TikTok, direct links…), preferring H.264 MP4 up to 1080p. |
| Manual extraction | browser | The `<video>` frame on screen is drawn to a canvas at its native `videoWidth × videoHeight` (only the video, never the player UI). The image is then uploaded so it joins the same gallery and ZIP. |
| Bulk extraction | backend | One FFmpeg pass with a `select` filter: for FPS/interval, the first source frame at or after each grid point (no drift, and the same source frame is never picked twice); for scenes, `scene` scores above a threshold set by the sensitivity slider. Exact timestamps come from `showinfo` PTS. Runs as a background job with progress and cancel. |
| Duplicates | backend | Frames within half a source frame of a frame already in the gallery are skipped. |
| ZIP | backend | Python `zipfile`. Selected frames are sorted by time and named `frame_001_00-12-350.jpg` (mm-ss-mmm). |

### Keyboard shortcuts

`Space` play/pause · `←`/`→` previous/next frame · `Shift+←/→` ±1 s · `E` extract frame.
In the timestamp fields: `↑`/`↓` change a value, `Enter` seeks and pauses, `Esc` cancels the edit.
In the gallery: click to select, `Shift`+click to select a range, double-click to preview, click a timestamp to jump there.

## API (summary)

```
POST   /api/projects/upload            multipart file      -> {jobId, projectId}
POST   /api/projects/url               {url}               -> {jobId, projectId}
GET    /api/jobs/{id}                  progress / result / error
POST   /api/jobs/{id}/cancel
GET    /api/projects/{id}/video[?download=1]  (supports Range; download=1 saves the full video with audio)
POST   /api/projects/{id}/bulk         {mode, value, sensitivity, start, end, maxFrames, format, quality}
POST   /api/projects/{id}/frames       multipart file + timestamp (manual capture)
GET    /api/projects/{id}/frames/{fid}[?thumb=1|download=1]
POST   /api/projects/{id}/frames/delete {ids}
POST   /api/projects/{id}/frames/clear
POST   /api/projects/{id}/zip          {ids}  -> application/zip
DELETE /api/projects/{id}
```

## Notes and limits

- Uploads are limited to 4 GB. URL downloads are capped at 1080p and 4 GB.
- Some platforms block downloads by region or IP, or require sign-in (TikTok often does). Those show up as a readable error.
- The server is meant to run locally. Don't expose it publicly: URL import fetches whatever link it is given.
