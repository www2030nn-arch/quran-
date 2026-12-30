#!/usr/bin/env python3
"""Transcode 114 Islam Sobhi surahs to compact Opus 14k VBR (.ogg) and frame PNG to centered WebP for Android APK."""
import argparse
import concurrent.futures
import json
import os
import pathlib
import re
import shutil
import subprocess

from PIL import Image, ImageChops

SRC_QURAN = pathlib.Path("/home/marwan/المستندات/workspace-plugin/workspace-quran")
ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT_AUDIO = ANDROID_ROOT / "audio-opus"
OUT_FRAME = ANDROID_ROOT / "web/assets/mushaf-frame.webp"
DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)")


def probe_duration_ms(ffmpeg_bin: str, path: pathlib.Path) -> int:
    proc = subprocess.run([ffmpeg_bin, "-hide_banner", "-i", str(path)], capture_output=True, text=True, timeout=30)
    match = DURATION_RE.search(proc.stderr)
    if not match:
        raise RuntimeError(f"Could not read duration for {path}")
    h, m, s = int(match.group(1)), int(match.group(2)), float(match.group(3))
    return int(round((h * 3600 + m * 60 + s) * 1000))


def convert_sura(sura: int, ffmpeg_bin: str, last_start_ms: int) -> tuple[int, int]:
    src = SRC_QURAN / "assets/audio/islam-sobhi" / f"{sura:03d}.mp3"
    dst = OUT_AUDIO / f"{sura:03d}.ogg"
    assert src.is_file(), f"Missing source MP3: {src}"
    tmp = OUT_AUDIO / f".{sura:03d}.{os.getpid()}.tmp.ogg"
    cmd = [
        ffmpeg_bin,
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        str(src),
        "-vn",
        "-map_metadata",
        "-1",
        "-ac",
        "1",
        "-c:a",
        "libopus",
        "-b:a",
        "14k",
        "-vbr",
        "on",
        "-application",
        "audio",
        str(tmp),
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=600)
        size = tmp.stat().st_size
        assert size > 1000, f"Output too small for sura {sura:03d}: {size}"
        with tmp.open("rb") as handle:
            assert handle.read(4) == b"OggS", f"Invalid Ogg header for sura {sura:03d}"
        dur_ms = probe_duration_ms(ffmpeg_bin, tmp)
        assert dur_ms >= last_start_ms, f"Sura {sura:03d} duration {dur_ms}ms < last start {last_start_ms}ms"
        tmp.replace(dst)
        return sura, size
    except Exception:
        if tmp.exists():
            tmp.unlink()
        raise


def build_centered_frame(src_frame: pathlib.Path, out_frame: pathlib.Path, ffmpeg_bin: str) -> None:
    """Horizontally center the ornamental frame on a pure white canvas and encode as WebP."""
    out_frame.parent.mkdir(parents=True, exist_ok=True)
    im = Image.open(src_frame).convert("RGB")
    w, h = im.size
    bg = Image.new("RGB", (w, h), (255, 255, 255))
    diff = ImageChops.difference(im, bg).convert("L")
    mask = diff.point(lambda v: 255 if v > 10 else 0)
    bbox = mask.getbbox()
    if bbox is None:
        raise RuntimeError(f"Frame image appears blank: {src_frame}")
    ol, _ot, or_, _ob = bbox
    ow = or_ - ol
    new_ol = (w - ow) // 2
    centered = Image.new("RGB", (w, h), (255, 255, 255))
    centered.paste(im.crop((ol, 0, or_, h)), (new_ol, 0))

    tmp_png = out_frame.parent / f".{out_frame.stem}.{os.getpid()}.tmp.png"
    tmp_webp = out_frame.with_suffix(".tmp.webp")
    try:
        centered.save(tmp_png, format="PNG")
        subprocess.run(
            [
                ffmpeg_bin,
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-i",
                str(tmp_png),
                "-c:v",
                "libwebp",
                "-quality",
                "82",
                "-compression_level",
                "6",
                str(tmp_webp),
            ],
            check=True,
        )
        tmp_webp.replace(out_frame)
    finally:
        if tmp_png.exists():
            tmp_png.unlink()
        if tmp_webp.exists():
            tmp_webp.unlink()
    print(
        f"Centered Frame WebP: {src_frame.stat().st_size:,} B -> {out_frame.stat().st_size:,} B "
        f"(x=[{ol}..{or_}] -> [{new_ol}..{new_ol + ow}], L={new_ol}px, R={w - (new_ol + ow)}px)",
        flush=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--frame-only",
        action="store_true",
        help="Only rebuild the centered mushaf-frame.webp without re-transcoding audio.",
    )
    args = parser.parse_args()

    ffmpeg_bin = shutil.which("ffmpeg") or "/home/marwan/.local/bin/ffmpeg"
    OUT_FRAME.parent.mkdir(parents=True, exist_ok=True)

    # Convert & horizontally center mushaf-frame.png -> mushaf-frame.webp
    src_frame = SRC_QURAN / "assets/decorations/mushaf-frame.png"
    build_centered_frame(src_frame, OUT_FRAME, ffmpeg_bin)
    if args.frame_only:
        return

    OUT_AUDIO.mkdir(parents=True, exist_ok=True)

    timings = json.loads((SRC_QURAN / "assets/audio-timings.json").read_text(encoding="utf-8"))
    workers = max(2, min(16, os.cpu_count() or 8))
    print(f"Transcoding 114 surahs to Opus 14k VBR (.ogg) using {workers} workers...", flush=True)
    total_bytes = 0
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [
            pool.submit(convert_sura, s, ffmpeg_bin, timings[str(s)][-1][0])
            for s in range(1, 115)
        ]
        for fut in concurrent.futures.as_completed(futures):
            _, sz = fut.result()
            total_bytes += sz
            done += 1
            if done % 20 == 0 or done == 114:
                print(f"  transcoded {done}/114", flush=True)

    print(f"Done: 114 Opus (.ogg) surahs = {total_bytes:,} bytes ({total_bytes / 1024 / 1024:.1f} MiB)", flush=True)


if __name__ == "__main__":
    main()
