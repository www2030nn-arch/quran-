#!/usr/bin/env python3
"""Build the balanced compact offline bundle for Android APK (~170 MiB total):
- 604 lossless WebP pages (001 & 002 original; 003..604 quantized to 16 colors with pure #FFFFFF background).
- 114 Islam Sobhi surahs transcoded to Opus 10k VBR -application voip (.ogg).
"""
import argparse
import concurrent.futures
import json
import os
import pathlib
import re
import shutil
import subprocess

from PIL import Image

SRC_QURAN = pathlib.Path("/home/marwan/المستندات/workspace-plugin/workspace-quran")
ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC_AUDIO_OGG = ANDROID_ROOT / "audio-opus"
SRC_AUDIO_M4A = SRC_QURAN / "assets/audio/islam-sobhi"
PAGES_OUT = ANDROID_ROOT / "pages-compact"
AUDIO_OUT = ANDROID_ROOT / "audio-opus-10k"
DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)")


def probe_duration_ms(ffmpeg_bin: str, path: pathlib.Path) -> int:
    proc = subprocess.run([ffmpeg_bin, "-hide_banner", "-i", str(path)], capture_output=True, text=True, timeout=30)
    match = DURATION_RE.search(proc.stderr)
    if not match:
        raise RuntimeError(f"Could not read duration for {path}")
    h, m, s = int(match.group(1)), int(match.group(2)), float(match.group(3))
    return int(round((h * 3600 + m * 60 + s) * 1000))


def compact_page(n: int) -> tuple[int, int]:
    name = f"{n:03d}.webp"
    src = SRC_QURAN / "assets/pages" / name
    dst = PAGES_OUT / name
    assert src.is_file(), f"Missing source page: {src}"
    src_size = src.stat().st_size

    # Keep opening ornate pages 1 & 2 byte-identical to original
    if n in (1, 2):
        shutil.copy2(src, dst)
        return n, dst.stat().st_size

    tmp = PAGES_OUT / f".{n:03d}.{os.getpid()}.tmp.webp"
    try:
        with Image.open(src) as im:
            rgb = im.convert("RGB")
            q = rgb.quantize(colors=16, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
            pal = q.getpalette()
            if pal is not None:
                for i in range(0, len(pal), 3):
                    r, g, b = pal[i], pal[i + 1], pal[i + 2]
                    if r >= 245 and g >= 245 and b >= 245:
                        pal[i], pal[i + 1], pal[i + 2] = 255, 255, 255
                q.putpalette(pal)
            q.convert("RGB").save(tmp, format="WEBP", lossless=True, method=6)
        if tmp.stat().st_size < src_size:
            tmp.replace(dst)
        else:
            tmp.unlink()
            shutil.copy2(src, dst)
        return n, dst.stat().st_size
    except Exception:
        if tmp.exists():
            tmp.unlink()
        raise


def compact_sura(sura: int, ffmpeg_bin: str, last_start_ms: int) -> tuple[int, int]:
    src = SRC_AUDIO_OGG / f"{sura:03d}.ogg"
    if not src.is_file():
        src = SRC_AUDIO_M4A / f"{sura:03d}.m4a"
    assert src.is_file(), f"Missing source audio for sura {sura:03d}"
    dst = AUDIO_OUT / f"{sura:03d}.ogg"
    tmp = AUDIO_OUT / f".{sura:03d}.{os.getpid()}.tmp.ogg"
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
        "10k",
        "-vbr",
        "on",
        "-application",
        "voip",
        str(tmp),
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=600)
        size = tmp.stat().st_size
        assert size > 1000, f"Output too small for sura {sura:03d}: {size}"
        with tmp.open("rb") as handle:
            assert handle.read(4) == b"OggS", f"Invalid OggS header for sura {sura:03d}"
        dur_ms = probe_duration_ms(ffmpeg_bin, tmp)
        assert dur_ms >= last_start_ms, f"Sura {sura:03d} duration {dur_ms}ms < last start {last_start_ms}ms"
        tmp.replace(dst)
        return sura, size
    except Exception:
        if tmp.exists():
            tmp.unlink()
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pages-only", action="store_true")
    parser.add_argument("--audio-only", action="store_true")
    args = parser.parse_args()

    do_pages = not args.audio_only
    do_audio = not args.pages_only
    workers = max(2, min(16, os.cpu_count() or 8))

    if do_pages:
        PAGES_OUT.mkdir(parents=True, exist_ok=True)
        print(f"Compacting 604 WebP pages (16-color pure-white lossless) using {workers} workers...", flush=True)
        total_pages = 0
        done = 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(compact_page, n) for n in range(1, 605)]
            for fut in concurrent.futures.as_completed(futures):
                _, sz = fut.result()
                total_pages += sz
                done += 1
                if done % 100 == 0 or done == 604:
                    print(f"  pages {done}/604", flush=True)
        print(f"Done pages: 604 files = {total_pages:,} bytes ({total_pages / 1024 / 1024:.1f} MiB)", flush=True)

    if do_audio:
        ffmpeg_bin = shutil.which("ffmpeg") or "/home/marwan/.local/bin/ffmpeg"
        AUDIO_OUT.mkdir(parents=True, exist_ok=True)
        timings = json.loads((SRC_QURAN / "assets/audio-timings.json").read_text(encoding="utf-8"))
        print(f"Transcoding 114 surahs to Opus 10k VBR voip (.ogg) using {workers} workers...", flush=True)
        total_audio = 0
        done = 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(compact_sura, s, ffmpeg_bin, timings[str(s)][-1][0]) for s in range(1, 115)]
            for fut in concurrent.futures.as_completed(futures):
                _, sz = fut.result()
                total_audio += sz
                done += 1
                if done % 20 == 0 or done == 114:
                    print(f"  audio {done}/114", flush=True)
        print(f"Done audio: 114 files = {total_audio:,} bytes ({total_audio / 1024 / 1024:.1f} MiB)", flush=True)


if __name__ == "__main__":
    main()
