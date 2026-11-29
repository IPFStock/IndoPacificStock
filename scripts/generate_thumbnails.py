#!/usr/bin/env python3
"""Extract JPEG posters from GitHub-hosted preview MP4s into thumbs/."""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
CATALOG_PATH = ROOT / "videos" / "catalog.json"
THUMBS_DIR = ROOT / "thumbs"
CROP_MARKER = THUMBS_DIR / ".tc-crop-applied"
FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
OUT_W, OUT_H = 1280, 720


def _top_letterbox_height(gray: np.ndarray) -> int:
    h = gray.shape[0]
    bar = 0
    for y in range(min(h, 80)):
        if float(np.median(gray[y])) >= 8:
            break
        bar += 1
    return bar


def strip_source_timecode(path: Path) -> bool:
    """Zoom-crop to 16:9, cutting the burned-in SRC TC (and letterbox) off the bottom."""
    img = cv2.imread(str(path))
    if img is None:
        return False
    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    y0 = _top_letterbox_height(gray)
    extra = max(96, int(round(h * 0.18)))
    y1 = h - extra
    if y1 <= y0 + 32:
        y1 = h - max(48, extra // 2)
    crop_h = y1 - y0
    crop_w = int(round(crop_h * 16 / 9))
    if crop_w > w:
        crop_w = w
        crop_h = int(round(crop_w * 9 / 16))
        y1 = min(h, y0 + crop_h)
        crop_h = y1 - y0
        crop_w = min(w, int(round(crop_h * 16 / 9)))
    x0 = max(0, (w - crop_w) // 2)
    cropped = img[y0 : y0 + crop_h, x0 : x0 + crop_w]
    if cropped.size == 0:
        return False
    out = cv2.resize(cropped, (OUT_W, OUT_H), interpolation=cv2.INTER_LANCZOS4)
    cv2.imwrite(str(path), out, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    return True


def jobs_from_catalog() -> list[tuple[str, str]]:
    data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    jobs = []
    for clip in data.get("clips") or []:
        slug = clip.get("slug") or (clip.get("technicalSpecs") or {}).get("slug")
        url = clip.get("videoUrl")
        if slug and url:
            jobs.append((slug, url))
    return jobs


def extract_one(slug: str, url: str, dest: Path, seek: str) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp.jpg")
    cmd = [
        FFMPEG,
        "-hide_banner",
        "-loglevel",
        "error",
        "-user_agent",
        "IPFStock-thumbs/1.0",
        "-ss",
        seek,
        "-i",
        url,
        "-frames:v",
        "1",
        "-vf",
        "scale=1280:-2",
        "-q:v",
        "5",
        "-y",
        str(tmp),
    ]
    subprocess.run(cmd, check=True, timeout=60, capture_output=True)
    if not tmp.exists() or tmp.stat().st_size < 2000:
        tmp.unlink(missing_ok=True)
        raise RuntimeError("empty or tiny JPEG")
    tmp.replace(dest)
    strip_source_timecode(dest)


def process(slug: str, url: str, force: bool) -> str:
    dest = THUMBS_DIR / f"{slug}.jpg"
    if dest.exists() and dest.stat().st_size > 2000 and not force:
        return "skip"
    try:
        extract_one(slug, url, dest, "1")
        return "ok"
    except Exception:
        try:
            extract_one(slug, url, dest, "0")
            return "ok-fallback"
        except Exception as err:
            return f"fail:{err}"


def strip_existing(*, force: bool = False) -> None:
    if CROP_MARKER.exists() and not force:
        raise SystemExit(
            f"{CROP_MARKER.name} exists — thumbs were already zoom-cropped. "
            "Re-run with --force to crop again (will zoom further)."
        )
    files = sorted(THUMBS_DIR.glob("*.jpg"))
    print(f"Zoom-cropping SRC TC off {len(files)} existing thumbnails", flush=True)
    ok = fail = 0
    for i, path in enumerate(files, 1):
        try:
            if not strip_source_timecode(path):
                raise RuntimeError("unreadable or empty crop")
            ok += 1
        except Exception as err:
            fail += 1
            print(f"  FAIL {path.name}: {err}", flush=True)
        if i % 50 == 0 or i == len(files):
            print(f"  {i}/{len(files)}  ok={ok} fail={fail}", flush=True)
    CROP_MARKER.write_text("zoom-crop\n", encoding="utf-8")
    print(f"Done. ok={ok} failed={fail}", flush=True)
    if fail:
        sys.exit(1)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--concurrency", type=int, default=6)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument(
        "--strip-only",
        action="store_true",
        help="Zoom-crop SRC TC off existing thumbs/ JPEGs without re-extracting",
    )
    args = parser.parse_args()

    if args.strip_only:
        strip_existing(force=args.force)
        return

    if not Path(FFMPEG).exists():
        raise SystemExit("ffmpeg not found")

    jobs = jobs_from_catalog()
    if args.limit:
        jobs = jobs[: args.limit]
    THUMBS_DIR.mkdir(parents=True, exist_ok=True)
    print(f"Extracting thumbnails for {len(jobs)} clips → {THUMBS_DIR}/", flush=True)

    ok = skip = fail = 0
    with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
        futures = {
            pool.submit(process, slug, url, args.force): slug for slug, url in jobs
        }
        done = 0
        for future in as_completed(futures):
            slug = futures[future]
            done += 1
            result = future.result()
            if result == "skip":
                skip += 1
            elif result.startswith("fail"):
                fail += 1
                print(f"  FAIL {slug}: {result[5:200]}", flush=True)
            else:
                ok += 1
            if done % 25 == 0 or done == len(jobs):
                print(f"  {done}/{len(jobs)}  ok={ok} skip={skip} fail={fail}", flush=True)

    print(f"Done. ok={ok} skipped={skip} failed={fail}", flush=True)
    if fail:
        sys.exit(1)


if __name__ == "__main__":
    main()
