#!/usr/bin/env python3
"""Download original 128 kb/s Islam Sobhi MP3s and perform a single-generation
transcode to clean Opus 16 kb/s VBR (.ogg) with -1.0 dB headroom.
"""
import argparse
import concurrent.futures
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

SRC_QURAN = pathlib.Path("/home/marwan/المستندات/workspace-plugin/workspace-quran")
ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
AUDIO_OUT = ANDROID_ROOT / "audio-opus-clean"
TIMINGS_PATH = SRC_QURAN / "assets" / "audio-timings.json"
TEMP_DIR = pathlib.Path(
    "/home/marwan/.gemini/antigravity/brain/8ed7ab4e-97d4-4ff7-8921-86bddbdcb64a/scratch/islam-sobhi-128k"
)
FFMPEG_BIN = "/home/marwan/.local/bin/ffmpeg"

WAY2QURAN_SURAS = frozenset({37, 39, 40, 45, 65})
MP3QURAN_URL = "https://cdn.mp3quran.net/audio/islam-sobhi/r1/{sura:03d}.mp3"
WAY2QURAN_URL = "https://media.way2quran.com/islam-sobhi/hafs-an-asim/{sura:03d}.mp3"

DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)")
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) QuranCleanAudioBuilder/1.0"
MAX_RETRIES = 3
DOWNLOAD_TIMEOUT_S = 90
TRANSCODE_TIMEOUT_S = 900
CHUNK_SIZE = 128 * 1024


def source_url_for_sura(sura: int) -> tuple[str, str]:
    if sura in WAY2QURAN_SURAS:
        return WAY2QURAN_URL.format(sura=sura), "way2quran"
    return MP3QURAN_URL.format(sura=sura), "mp3quran"


def _synchsafe_int(data: bytes) -> int:
    return ((data[0] & 0x7F) << 21) | ((data[1] & 0x7F) << 14) | ((data[2] & 0x7F) << 7) | (data[3] & 0x7F)


def _decode_id3_text(payload: bytes) -> str:
    if not payload:
        return ""
    enc = payload[0]
    raw = payload[1:]
    try:
        if enc == 0:
            return raw.decode("latin-1", errors="ignore")
        if enc == 1:
            return raw.decode("utf-16", errors="ignore")
        if enc == 2:
            return raw.decode("utf-16-be", errors="ignore")
        if enc == 3:
            return raw.decode("utf-8", errors="ignore")
    except Exception:
        return ""
    return raw.decode("latin-1", errors="ignore")


def extract_id3_text(mp3_path: pathlib.Path) -> str:
    chunks: list[str] = []
    size = mp3_path.stat().st_size
    with mp3_path.open("rb") as handle:
        header = handle.read(10)
        if len(header) == 10 and header[:3] == b"ID3":
            version = header[3]
            flags = header[5]
            tag_size = _synchsafe_int(header[6:10])
            tag_data = handle.read(min(tag_size, 2 * 1024 * 1024))
            pos = 0
            # Skip ID3v2.3/v2.4 extended header if present
            if (flags & 0x40) and len(tag_data) >= 4:
                if version == 4:
                    ext_size = _synchsafe_int(tag_data[:4])
                    pos = ext_size
                else:
                    ext_size = int.from_bytes(tag_data[:4], "big")
                    pos = 4 + ext_size
            if version == 2:
                while pos + 6 <= len(tag_data):
                    frame_id = tag_data[pos : pos + 3]
                    frame_len = int.from_bytes(tag_data[pos + 3 : pos + 6], "big")
                    pos += 6
                    if frame_id == b"\x00\x00\x00" or frame_len <= 0:
                        break
                    payload = tag_data[pos : pos + frame_len]
                    pos += frame_len
                    if frame_id.startswith(b"T") or frame_id == b"COM":
                        chunks.append(_decode_id3_text(payload))
            else:
                while pos + 10 <= len(tag_data):
                    frame_id = tag_data[pos : pos + 4]
                    if frame_id == b"\x00\x00\x00\x00":
                        break
                    raw_len = tag_data[pos + 4 : pos + 8]
                    frame_len = _synchsafe_int(raw_len) if version == 4 else int.from_bytes(raw_len, "big")
                    pos += 10
                    if frame_len <= 0 or pos + frame_len > len(tag_data):
                        break
                    payload = tag_data[pos : pos + frame_len]
                    pos += frame_len
                    if frame_id.startswith(b"T") or frame_id == b"COMM":
                        chunks.append(_decode_id3_text(payload))
        if size >= 128:
            handle.seek(size - 128)
            tail = handle.read(128)
            if tail[:3] == b"TAG":
                chunks.append(tail[3:].decode("latin-1", errors="ignore"))

    # Also cross-check only the Metadata: block from ffmpeg (exclude file path line!)
    try:
        proc = subprocess.run(
            [FFMPEG_BIN, "-hide_banner", "-i", str(mp3_path)],
            capture_output=True,
            text=True,
            timeout=30,
        )
        in_metadata = False
        for line in proc.stderr.splitlines():
            stripped = line.strip()
            if stripped.startswith("Metadata:"):
                in_metadata = True
                continue
            if in_metadata:
                if stripped.startswith("Duration:") or stripped.startswith("Stream #"):
                    break
                chunks.append(stripped)
    except Exception:
        pass

    return " ".join(c.replace("\x00", " ") for c in chunks)


def is_valid_mp3_magic(mp3_path: pathlib.Path) -> bool:
    with mp3_path.open("rb") as handle:
        head = handle.read(4)
    if len(head) < 2:
        return False
    if head[:3] == b"ID3":
        return True
    # MPEG audio frame sync: 11 set bits
    return head[0] == 0xFF and (head[1] & 0xE0) == 0xE0


def verify_source_mp3(sura: int, mp3_path: pathlib.Path, source_name: str) -> None:
    if not mp3_path.is_file() or mp3_path.stat().st_size < 10_000:
        raise RuntimeError(f"Sura {sura:03d}: invalid/tiny MP3 file")
    if not is_valid_mp3_magic(mp3_path):
        raise RuntimeError(f"Sura {sura:03d}: invalid MP3/ID3 magic header")

    meta_text = extract_id3_text(mp3_path).lower()
    if "minshawi" in meta_text or "منشاوي" in meta_text:
        raise RuntimeError(f"Sura {sura:03d}: rejected MP3 containing Minshawi metadata!")

    if source_name == "mp3quran":
        if "islam" not in meta_text and "sobhi" not in meta_text:
            raise RuntimeError(
                f"Sura {sura:03d}: mp3quran ID3 check failed (missing 'islam'/'sobhi' in metadata)"
            )


def download_sura(sura: int) -> tuple[int, pathlib.Path, str]:
    url, source_name = source_url_for_sura(sura)
    dst = TEMP_DIR / f"{sura:03d}.mp3"

    if dst.is_file() and dst.stat().st_size >= 10_000:
        try:
            verify_source_mp3(sura, dst, source_name)
            return sura, dst, source_name
        except Exception:
            dst.unlink(missing_ok=True)

    last_err: Exception | None = None
    for attempt in range(1, MAX_RETRIES + 1):
        part = TEMP_DIR / f".{sura:03d}.{os.getpid()}.{attempt}.part"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=DOWNLOAD_TIMEOUT_S) as resp:
                status = getattr(resp, "status", 200)
                if status != 200:
                    raise RuntimeError(f"HTTP {status} for {url}")
                with part.open("wb") as out:
                    while True:
                        chunk = resp.read(CHUNK_SIZE)
                        if not chunk:
                            break
                        out.write(chunk)
            verify_source_mp3(sura, part, source_name)
            part.replace(dst)
            return sura, dst, source_name
        except Exception as exc:
            part.unlink(missing_ok=True)
            last_err = exc
            if attempt < MAX_RETRIES:
                time.sleep(2 * attempt)
    raise RuntimeError(f"Sura {sura:03d} download failed after {MAX_RETRIES} retries ({url}): {last_err}")


def probe_audio_info(path: pathlib.Path) -> tuple[int, int]:
    """Return (duration_ms, channels) parsed from ffmpeg -i stderr."""
    proc = subprocess.run(
        [FFMPEG_BIN, "-hide_banner", "-i", str(path)],
        capture_output=True,
        text=True,
        timeout=30,
    )
    match = DURATION_RE.search(proc.stderr)
    if not match:
        raise RuntimeError(f"Could not read duration for {path}")
    hours, minutes, seconds = int(match.group(1)), int(match.group(2)), float(match.group(3))
    dur_ms = int(round((hours * 3600 + minutes * 60 + seconds) * 1000))
    channels = 1 if re.search(r"Audio:.*\bmono\b", proc.stderr) else 2
    return dur_ms, channels


def probe_duration_ms(path: pathlib.Path) -> int:
    dur_ms, _ = probe_audio_info(path)
    return dur_ms


def transcode_sura(
    sura: int, mp3_path: pathlib.Path, last_start_ms: int, bitrate: str = "16k"
) -> tuple[int, int, int]:
    dst = AUDIO_OUT / f"{sura:03d}.ogg"
    last_err: Exception | None = None
    _, src_channels = probe_audio_info(mp3_path)
    # Use unity-sum pan downmix for stereo inputs so correlated speech doesn't get FFmpeg's +3 dB -ac 1 boost.
    af_filter = (
        "pan=mono|c0=0.5*c0+0.5*c1,volume=-1.0dB"
        if src_channels >= 2
        else "volume=-1.0dB"
    )

    for attempt in range(1, MAX_RETRIES + 1):
        tmp = AUDIO_OUT / f".{sura:03d}.{os.getpid()}.{attempt}.tmp.ogg"
        cmd = [
            FFMPEG_BIN,
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(mp3_path),
            "-vn",
            "-map_metadata",
            "-1",
            "-ac",
            "1",
            "-af",
            af_filter,
            "-c:a",
            "libopus",
            "-b:a",
            bitrate,
            "-vbr",
            "on",
            "-application",
            "audio",
            "-compression_level",
            "10",
            str(tmp),
        ]
        try:
            subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=TRANSCODE_TIMEOUT_S)
            size = tmp.stat().st_size
            if size <= 1000:
                raise RuntimeError(f"Sura {sura:03d} output too small: {size} bytes")
            with tmp.open("rb") as handle:
                header = handle.read(4)
            if header != b"OggS":
                raise RuntimeError(f"Sura {sura:03d} invalid OggS header: {header!r}")
            dur_ms = probe_duration_ms(tmp)
            if dur_ms < last_start_ms:
                raise RuntimeError(
                    f"Sura {sura:03d} duration {dur_ms}ms < last_start_ms {last_start_ms}ms"
                )
            tmp.replace(dst)
            return sura, size, dur_ms
        except Exception as exc:
            tmp.unlink(missing_ok=True)
            last_err = exc
            if attempt < MAX_RETRIES:
                time.sleep(1 * attempt)
    raise RuntimeError(f"Sura {sura:03d} transcode failed after {MAX_RETRIES} retries: {last_err}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download-workers", type=int, default=6)
    parser.add_argument("--transcode-workers", type=int, default=12)
    parser.add_argument("--bitrate", default="16k")
    parser.add_argument("--cleanup-temp", action="store_true")
    args = parser.parse_args()

    TEMP_DIR.mkdir(parents=True, exist_ok=True)
    AUDIO_OUT.mkdir(parents=True, exist_ok=True)
    timings = json.loads(TIMINGS_PATH.read_text(encoding="utf-8"))

    # Download and transcode in an overlapped pipeline
    print(
        f"Building 114 clean Opus {args.bitrate} surahs "
        f"(download_workers={args.download_workers}, transcode_workers={args.transcode_workers})...",
        flush=True,
    )
    t0 = time.monotonic()
    total_bytes = 0
    total_dur_ms = 0
    downloaded = 0
    transcoded = 0
    transcode_futures: list[concurrent.futures.Future[tuple[int, int, int]]] = []

    with (
        concurrent.futures.ThreadPoolExecutor(max_workers=args.download_workers) as dl_pool,
        concurrent.futures.ThreadPoolExecutor(max_workers=args.transcode_workers) as enc_pool,
    ):
        dl_futures = {dl_pool.submit(download_sura, s): s for s in range(1, 115)}
        for fut in concurrent.futures.as_completed(dl_futures):
            sura, mp3_path, source_name = fut.result()
            downloaded += 1
            if downloaded % 20 == 0 or downloaded == 114 or sura in WAY2QURAN_SURAS:
                print(
                    f"  [dl {downloaded:3d}/114] sura {sura:03d} ({source_name}, "
                    f"{mp3_path.stat().st_size / 1024 / 1024:.2f} MiB) verified",
                    flush=True,
                )
            last_start_ms = int(timings[str(sura)][-1][0])
            transcode_futures.append(
                enc_pool.submit(transcode_sura, sura, mp3_path, last_start_ms, args.bitrate)
            )

        for fut in concurrent.futures.as_completed(transcode_futures):
            sura, size, dur_ms = fut.result()
            total_bytes += size
            total_dur_ms += dur_ms
            transcoded += 1
            if transcoded % 20 == 0 or transcoded == 114 or sura in WAY2QURAN_SURAS:
                kbps = (size * 8.0) / dur_ms if dur_ms else 0.0
                print(
                    f"  [enc {transcoded:3d}/114] sura {sura:03d} -> "
                    f"{size / 1024 / 1024:.2f} MiB ({dur_ms / 1000:.1f}s, {kbps:.1f} kb/s)",
                    flush=True,
                )

    elapsed = time.monotonic() - t0
    avg_kbps = (total_bytes * 8.0) / total_dur_ms if total_dur_ms else 0.0
    print(
        f"DONE in {elapsed:.1f}s: 114 files, {total_bytes:,} bytes "
        f"({total_bytes / 1024 / 1024:.2f} MiB), avg_bitrate={avg_kbps:.2f} kb/s",
        flush=True,
    )

    if args.cleanup_temp and TEMP_DIR.exists():
        shutil.rmtree(TEMP_DIR)
        print(f"Cleaned up temp dir: {TEMP_DIR}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
