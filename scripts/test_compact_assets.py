#!/usr/bin/env python3
"""TDD tests verifying the balanced compact offline bundle (Opus 10k voip + 16-color pure-white lossless WebP)."""
import pathlib
import sys

from PIL import Image

SRC_QURAN = pathlib.Path("/home/marwan/المستندات/workspace-plugin/workspace-quran")
ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
PAGES_OUT = ANDROID_ROOT / "pages-compact"
AUDIO_OUT = ANDROID_ROOT / "audio-opus-10k"


def test_compact_pages() -> None:
    assert PAGES_OUT.is_dir(), f"Missing compact pages dir: {PAGES_OUT}"
    pages = sorted(PAGES_OUT.glob("*.webp"))
    assert len(pages) == 604, f"Expected 604 compact WebP pages, got {len(pages)}"
    total_bytes = sum(p.stat().st_size for p in pages)
    total_mib = total_bytes / 1024 / 1024
    assert total_mib < 58.0, f"Compact pages too large: {total_mib:.2f} MiB (expected < 58 MiB)"

    # Opening ornate pages 1 & 2 must stay byte-identical to source
    for n in (1, 2):
        src = SRC_QURAN / "assets/pages" / f"{n:03d}.webp"
        dst = PAGES_OUT / f"{n:03d}.webp"
        assert dst.read_bytes() == src.read_bytes(), f"Opening page {n:03d}.webp must remain original"

    # Spot-check interior pages keep original dimensions and pure white corners for seamless multiply blend
    for n in (3, 42, 300, 604):
        src = SRC_QURAN / "assets/pages" / f"{n:03d}.webp"
        dst = PAGES_OUT / f"{n:03d}.webp"
        with Image.open(src) as sim, Image.open(dst) as dim:
            assert dim.size == sim.size, f"Page {n:03d} size changed: {dim.size} vs {sim.size}"
            rgb = dim.convert("RGB")
            corner = rgb.getpixel((0, 0))
            assert corner == (255, 255, 255), f"Page {n:03d} corner not pure white: {corner}"


def test_compact_audio() -> None:
    assert AUDIO_OUT.is_dir(), f"Missing compact audio dir: {AUDIO_OUT}"
    oggs = sorted(AUDIO_OUT.glob("*.ogg"))
    assert len(oggs) == 114, f"Expected 114 Opus 10k .ogg files, got {len(oggs)}"
    total_bytes = 0
    for s in range(1, 115):
        p = AUDIO_OUT / f"{s:03d}.ogg"
        assert p.is_file(), f"Missing {p.name}"
        sz = p.stat().st_size
        assert sz > 1000, f"Unexpected tiny audio file {p.name}: {sz} bytes"
        with p.open("rb") as handle:
            assert handle.read(4) == b"OggS", f"Invalid OggS header in {p.name}"
        total_bytes += sz
    total_mib = total_bytes / 1024 / 1024
    assert total_mib < 128.0, f"Compact audio too large: {total_mib:.2f} MiB (expected < 128 MiB)"


def main() -> int:
    failed = 0
    for fn in (test_compact_pages, test_compact_audio):
        try:
            fn()
            print(f"PASS: {fn.__name__}")
        except AssertionError as exc:
            print(f"FAIL: {fn.__name__}: {exc}")
            failed += 1
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
