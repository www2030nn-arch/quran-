#!/usr/bin/env python3
"""TDD tests verifying the clean single-generation Opus 16k Islam Sobhi audio bundle."""
import json
import pathlib
import re
import subprocess
import sys

SRC_QURAN = pathlib.Path("/home/marwan/المستندات/workspace-plugin/workspace-quran")
ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
AUDIO_OUT = ANDROID_ROOT / "audio-opus-clean"
TIMINGS_PATH = SRC_QURAN / "assets" / "audio-timings.json"
FFMPEG_BIN = "/home/marwan/.local/bin/ffmpeg"

DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)")
MAX_VOL_RE = re.compile(r"max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB")
MEAN_VOL_RE = re.compile(r"mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB")
VOLUMEDETECT_SURAS = (1, 2, 37, 114)
MIN_AVG_BITRATE_KBPS = 14.0
MAX_AVG_BITRATE_KBPS = 23.0
MAX_TOTAL_MIB = 265.0
MAX_PEAK_DB = -0.5


def probe_duration_ms(path: pathlib.Path) -> int:
    proc = subprocess.run(
        [FFMPEG_BIN, "-hide_banner", "-i", str(path)],
        capture_output=True,
        text=True,
        timeout=30,
    )
    match = DURATION_RE.search(proc.stderr)
    if not match:
        raise AssertionError(f"Could not parse duration for {path.name}")
    hours, minutes, seconds = int(match.group(1)), int(match.group(2)), float(match.group(3))
    return int(round((hours * 3600 + minutes * 60 + seconds) * 1000))


def probe_volume_db(path: pathlib.Path) -> tuple[float, float | None]:
    proc = subprocess.run(
        [FFMPEG_BIN, "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
        text=True,
        timeout=300,
    )
    max_match = MAX_VOL_RE.search(proc.stderr)
    if not max_match:
        raise AssertionError(f"Could not parse max_volume for {path.name}")
    mean_match = MEAN_VOL_RE.search(proc.stderr)
    mean_db = float(mean_match.group(1)) if mean_match else None
    return float(max_match.group(1)), mean_db


def test_clean_audio_files_bitrate_and_duration() -> dict:
    assert AUDIO_OUT.is_dir(), f"Missing clean audio dir: {AUDIO_OUT}"
    oggs = sorted(AUDIO_OUT.glob("*.ogg"))
    assert len(oggs) == 114, f"Expected 114 .ogg files in {AUDIO_OUT}, got {len(oggs)}"

    timings = json.loads(TIMINGS_PATH.read_text(encoding="utf-8"))
    total_bytes = 0
    total_duration_ms = 0
    bitrates = []

    for sura in range(1, 115):
        path = AUDIO_OUT / f"{sura:03d}.ogg"
        assert path.is_file(), f"Missing {path.name}"
        size = path.stat().st_size
        assert size > 1000, f"Unexpected tiny audio file {path.name}: {size} bytes"
        with path.open("rb") as handle:
            header = handle.read(4)
        assert header == b"OggS", f"Invalid OggS header in {path.name}: {header!r}"

        dur_ms = probe_duration_ms(path)
        last_start_ms = int(timings[str(sura)][-1][0])
        assert dur_ms >= last_start_ms, (
            f"Sura {sura:03d} duration {dur_ms}ms < last_start_ms {last_start_ms}ms"
        )
        bitrate_kbps = (size * 8.0) / dur_ms
        bitrates.append(bitrate_kbps)
        total_bytes += size
        total_duration_ms += dur_ms

    weighted_avg_kbps = (total_bytes * 8.0) / total_duration_ms
    simple_avg_kbps = sum(bitrates) / len(bitrates)
    total_mib = total_bytes / (1024 * 1024)
    assert weighted_avg_kbps >= MIN_AVG_BITRATE_KBPS, (
        f"Weighted average bitrate {weighted_avg_kbps:.2f} kb/s < {MIN_AVG_BITRATE_KBPS} kb/s"
    )
    assert weighted_avg_kbps <= MAX_AVG_BITRATE_KBPS, (
        f"Weighted average bitrate {weighted_avg_kbps:.2f} kb/s > {MAX_AVG_BITRATE_KBPS} kb/s"
    )
    assert total_mib <= MAX_TOTAL_MIB, (
        f"Total audio size {total_mib:.2f} MiB > {MAX_TOTAL_MIB} MiB"
    )
    assert simple_avg_kbps >= MIN_AVG_BITRATE_KBPS, (
        f"Mean per-sura bitrate {simple_avg_kbps:.2f} kb/s < {MIN_AVG_BITRATE_KBPS} kb/s"
    )
    return {
        "files": 114,
        "total_bytes": total_bytes,
        "total_mib": total_mib,
        "total_duration_s": total_duration_ms / 1000.0,
        "weighted_avg_kbps": weighted_avg_kbps,
        "simple_avg_kbps": simple_avg_kbps,
        "min_kbps": min(bitrates),
        "max_kbps": max(bitrates),
    }


def test_clean_audio_volumedetect() -> dict[int, dict[str, float | None]]:
    results: dict[int, dict[str, float | None]] = {}
    for sura in VOLUMEDETECT_SURAS:
        path = AUDIO_OUT / f"{sura:03d}.ogg"
        assert path.is_file(), f"Missing {path.name}"
        max_db, mean_db = probe_volume_db(path)
        results[sura] = {"max_volume_db": max_db, "mean_volume_db": mean_db}
        assert max_db <= MAX_PEAK_DB, (
            f"Sura {sura:03d} max_volume {max_db:.1f} dB > {MAX_PEAK_DB:.1f} dB"
        )
    return results


def main() -> int:
    failed = 0
    try:
        stats = test_clean_audio_files_bitrate_and_duration()
        print(
            "PASS: test_clean_audio_files_bitrate_and_duration "
            f"({stats['files']} files, {stats['total_mib']:.2f} MiB, "
            f"weighted_avg={stats['weighted_avg_kbps']:.2f} kb/s, "
            f"mean={stats['simple_avg_kbps']:.2f} kb/s, "
            f"range={stats['min_kbps']:.2f}-{stats['max_kbps']:.2f} kb/s)"
        )
    except AssertionError as exc:
        print(f"FAIL: test_clean_audio_files_bitrate_and_duration: {exc}")
        failed += 1

    try:
        vol = test_clean_audio_volumedetect()
        summary = ", ".join(
            f"{s:03d}: max={v['max_volume_db']:.1f}dB mean={v['mean_volume_db']:.1f}dB"
            for s, v in vol.items()
        )
        print(f"PASS: test_clean_audio_volumedetect ({summary})")
    except AssertionError as exc:
        print(f"FAIL: test_clean_audio_volumedetect: {exc}")
        failed += 1

    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
